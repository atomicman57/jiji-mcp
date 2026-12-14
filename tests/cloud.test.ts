import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  Miniflare,
  convertV4MiniflareOptions,
  type RequestInit,
  type Response as MfResponse,
} from "miniflare";

const base = "https://jiji.test";
const COMPANION_TOKEN = "a".repeat(64);

interface BridgeJob {
  id: string;
  path?: string;
  request: { action?: string; resource?: string; id?: string };
}
interface JobsBody {
  jobs: BridgeJob[];
}
interface ToolCallBody {
  result: { isError?: boolean; content: { text: string }[]; tools: unknown[] };
}
type Waiter = (response: Response) => void;
type MiniflareSocket = NonNullable<MfResponse["webSocket"]>;

const readJson = <T>(response: { json(): Promise<unknown> }): Promise<T> =>
  response.json() as Promise<T>;
const firstMatch = (text: string, pattern: RegExp): string => {
  const value = pattern.exec(text)?.[1];
  assert.ok(value, `expected ${String(pattern)} to match`);
  return value;
};
const cookieOf = (response: MfResponse): string => {
  const header = response.headers.get("set-cookie");
  assert.ok(header);
  return header.split(";")[0] ?? "";
};

test("cloud OAuth pairing, PKCE, isolation, and browser routing", { timeout: 180000 }, async () => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      name: "jiji",
      modules: true,
      scriptPath: new URL("../work/cloud-build/worker.js", import.meta.url).pathname,
      compatibilityDate: "2026-10-01",
      compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
      d1Databases: ["MCP_STORAGE"],
      durableObjects: {
        BRIDGES: { className: "JijiBridge", useSQLite: true },
      },
    }),
  );
  const sockets: MiniflareSocket[] = [];
  try {
    const db = (await mf.getBindings<{ MCP_STORAGE: D1Database }>()).MCP_STORAGE;
    for (const sql of readFileSync(new URL("../cloud/d1-schema.sql", import.meta.url), "utf8")
      .split(";")
      .filter((s) => s.trim()))
      await db.prepare(sql).run();
    const dispatch = (path: string, init: RequestInit = {}) => mf.dispatchFetch(base + path, init);
    const queuedJobs: BridgeJob[] = [];
    const waiters: Waiter[] = [];
    async function connectSocket(token = COMPANION_TOKEN): Promise<MiniflareSocket> {
      const response = await dispatch("/bridge/socket", {
        headers: { Upgrade: "websocket", Authorization: "Bearer " + token },
      });
      assert.equal(response.status, 101);
      const socket = response.webSocket;
      assert.ok(socket);
      sockets.push(socket);
      const ready = new Promise<void>((resolve) => {
        socket.addEventListener("message", (event) => {
          const message = JSON.parse(event.data as string) as {
            type: string;
            job?: BridgeJob;
          };
          if (message.type === "ready") resolve();
          if (message.type === "job" && message.job) {
            const waiter = waiters.shift();
            if (waiter) waiter(Response.json({ jobs: [message.job] }));
            else queuedJobs.push(message.job);
          }
        });
      });
      socket.accept();
      await ready;
      return socket;
    }
    const companion = await connectSocket();
    const nextJobResponse = (): Promise<Response> => {
      const queued = queuedJobs.shift();
      return queued
        ? Promise.resolve(Response.json({ jobs: [queued] }))
        : new Promise<Response>((resolve) => waiters.push(resolve));
    };
    const browser = (
      path: string,
      body: { id?: string; result?: unknown; [key: string]: unknown } = {},
      token = COMPANION_TOKEN,
    ) => {
      if (path === "/bridge/result" && token === COMPANION_TOKEN) {
        const { id, ...result } = body;
        companion.send(
          JSON.stringify({
            type: "result",
            id,
            result: body.result ?? result,
          }),
        );
        return Promise.resolve({
          status: 200,
          json: () => Promise.resolve({ ok: true }),
        });
      }
      return dispatch(path, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    };
    assert.equal(
      (
        await dispatch("/bridge/socket", {
          headers: { Upgrade: "websocket" },
        })
      ).status,
      401,
    );
    assert.equal((await browser("/bridge/poll")).status, 426);
    assert.equal(
      (
        await dispatch("/bridge/socket", {
          headers: {
            Upgrade: "websocket",
            Authorization: "Bearer " + "a".repeat(64),
            Origin: "https://hostile.example",
          },
        })
      ).status,
      403,
    );
    const unauth = await dispatch("/mcp", { method: "POST" });
    assert.equal(unauth.status, 401);
    assert.match(unauth.headers.get("www-authenticate") ?? "", /resource_metadata/);
    const pair = await readJson<{ code: string }>(await browser("/bridge/pair"));
    assert.match(pair.code, /^[a-f0-9]{20}$/);
    const reg = await dispatch("/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Test agent",
        redirect_uris: ["https://client.example/callback"],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    });
    assert.equal(reg.status, 201);
    const client = await readJson<{ client_id: string }>(reg);
    const verifier = "x".repeat(64);
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const authQuery = new URLSearchParams({
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: "https://client.example/callback",
      scope: "jiji:read offline_access",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "test-state",
      resource: base,
    });
    const page = await dispatch(`/authorize?${authQuery.toString()}`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("referrer-policy"), "same-origin");
    const text = await page.text();
    const handle = firstMatch(text, /name="handle" value="([^"]+)"/);
    const cookie = cookieOf(page);
    const approve = await dispatch("/authorize", {
      method: "POST",
      headers: {
        Origin: base,
        Cookie: cookie,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        handle,
        code: pair.code,
        decision: "approve",
      }),
    });
    const result = await approve.text();
    assert.match(result, /Jiji connected/);
    const callback = firstMatch(result, /href="([^"]+)"/).replaceAll("&#38;", "&");
    const code = new URL(callback).searchParams.get("code");
    assert.ok(code);
    const tokenResponse = await dispatch("/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: client.client_id,
        code,
        redirect_uri: "https://client.example/callback",
        code_verifier: verifier,
        resource: base,
      }),
    });
    assert.equal(tokenResponse.status, 200);
    let tokens = await readJson<{ access_token: string }>(tokenResponse);
    assert.ok(tokens.access_token);
    const rpc = (method: string, params: unknown, id = 1) =>
      dispatch("/mcp", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + tokens.access_token,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      });
    const list = await readJson<ToolCallBody>(await rpc("tools/list", {}));
    assert.equal(list.result.tools.length, 21);
    const poll = nextJobResponse();
    const search = rpc("tools/call", {
      name: "jiji_search",
      arguments: { query: "router", limit: 1 },
    });
    const jobs = await readJson<JobsBody>(await poll);
    assert.equal(jobs.jobs.length, 1);
    const job = jobs.jobs[0];
    assert.ok(job);
    assert.match(job.path ?? "", /query=router/);
    const wrong = await connectSocket("b".repeat(64));
    wrong.send(
      JSON.stringify({
        type: "result",
        id: job.id,
        result: { status: 200, body: {} },
      }),
    );
    assert.equal(
      await Promise.race([
        search.then(() => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 40)),
      ]),
      true,
    );
    wrong.close(1000);
    const delivered = await browser("/bridge/result", {
      id: job.id,
      status: 200,
      body: {
        adverts_list: {
          count: 2,
          adverts: [
            {
              guid: "abcdefgh23456789",
              title: "Another router",
              url: "/second.html",
              price_obj: { value: 200 },
            },
            {
              guid: "abcdefgh12345678",
              title: "Test router",
              url: "/test.html",
              price_obj: { value: 100 },
            },
          ],
        },
      },
    });
    assert.equal(delivered.status, 200);
    const answer = await readJson<ToolCallBody>(await search);
    const answerText = answer.result.content[0]?.text ?? "";
    assert.match(answerText, /Another router/);
    const nextCursor = (JSON.parse(answerText) as { next_cursor?: string }).next_cursor;
    assert.ok(nextCursor);
    const userId = createHash("sha256").update(COMPANION_TOKEN).digest("hex");
    await mf.unsafeEvictDurableObject("jiji", "JijiBridge", {
      name: userId,
      webSockets: "hibernate",
    });
    assert.equal(
      (await readJson<{ connected: boolean }>(await browser("/bridge/status"))).connected,
      true,
    );
    const nextPage = await readJson<ToolCallBody>(
      await rpc("tools/call", {
        name: "jiji_next_page",
        arguments: { cursor: nextCursor, limit: 1 },
      }),
    );
    assert.match(nextPage.result.content[0]?.text ?? "", /Test router/);
    // Buffered cursors do not exercise the socket after hibernation.
    // A fresh browser job must complete through the retained connection too.
    const resumedStatus = rpc("tools/call", {
      name: "jiji_connection_status",
      arguments: {},
    });
    const resumedJob = (await readJson<JobsBody>(await nextJobResponse())).jobs[0];
    assert.ok(resumedJob);
    assert.equal(resumedJob.request.action, "status");
    await browser("/bridge/result", {
      id: resumedJob.id,
      result: { connected: true, signed_in: true },
    });
    const resumedAnswer = await readJson<ToolCallBody>(await resumedStatus);
    assert.equal(resumedAnswer.result.isError, undefined);
    assert.equal(
      (
        JSON.parse(resumedAnswer.result.content[0]?.text ?? "{}") as {
          signed_in?: boolean;
        }
      ).signed_in,
      true,
    );
    // Older grants cannot gain private account access through a client header.
    const denied = await dispatch("/mcp", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + tokens.access_token,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "X-Jiji-Account-Access": "1",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "jiji_account_data",
          arguments: { resource: "balance" },
        },
      }),
    });
    const deniedBody = await readJson<ToolCallBody>(denied);
    assert.equal(deniedBody.result.isError, true);
    assert.match(deniedBody.result.content[0]?.text ?? "", /not been granted/);
    // Reconnect and explicitly opt in to the expanded account features.
    const secondPair = await readJson<{ code: string }>(await browser("/bridge/pair"));
    const secondPage = await dispatch(`/authorize?${authQuery.toString()}`);
    const secondHtml = await secondPage.text();
    assert.match(secondHtml, /name="account_access"/);
    const secondApprove = await dispatch("/authorize", {
      method: "POST",
      headers: {
        Origin: base,
        Cookie: cookieOf(secondPage),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        handle: firstMatch(secondHtml, /name="handle" value="([^"]+)"/),
        code: secondPair.code,
        decision: "approve",
        account_access: "yes",
      }),
    });
    const secondCallback = firstMatch(await secondApprove.text(), /href="([^"]+)"/).replaceAll(
      "&#38;",
      "&",
    );
    const secondCode = new URL(secondCallback).searchParams.get("code");
    assert.ok(secondCode);
    const secondTokens = await dispatch("/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: client.client_id,
        code: secondCode,
        redirect_uri: "https://client.example/callback",
        code_verifier: verifier,
        resource: base,
      }),
    });
    assert.equal(secondTokens.status, 200);
    tokens = await readJson<{ access_token: string }>(secondTokens);
    const accountPoll = nextJobResponse();
    const accountCall = rpc("tools/call", {
      name: "jiji_account_data",
      arguments: { resource: "balance" },
    });
    const accountJob = (await readJson<JobsBody>(await accountPoll)).jobs[0];
    assert.ok(accountJob);
    assert.equal(accountJob.request.resource, "balance");
    await browser("/bridge/result", {
      id: accountJob.id,
      result: { status: 200, body: { balance: 123 } },
    });
    assert.match(
      (await readJson<ToolCallBody>(await accountCall)).result.content[0]?.text ?? "",
      /123/,
    );
    // Approval IDs and transport IDs must never overwrite each other.
    const planId = "11111111-1111-4111-8111-111111111111";
    const planPoll = nextJobResponse();
    const planCall = rpc("tools/call", {
      name: "jiji_action_status",
      arguments: { id: planId },
    });
    const planJob = (await readJson<JobsBody>(await planPoll)).jobs[0];
    assert.ok(planJob);
    assert.notEqual(planJob.id, planId);
    assert.equal(planJob.request.id, planId);
    await browser("/bridge/result", {
      id: planJob.id,
      result: { id: planId, state: "pending" },
    });
    assert.match(
      (await readJson<ToolCallBody>(await planCall)).result.content[0]?.text ?? "",
      new RegExp(planId),
    );
    const replay = await dispatch("/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: client.client_id,
        code,
        redirect_uri: "https://client.example/callback",
        code_verifier: verifier,
        resource: base,
      }),
    });
    assert.notEqual(replay.status, 200);
    const interruptedJob = nextJobResponse();
    const interruptedCall = rpc("tools/call", {
      name: "jiji_action_status",
      arguments: { id: planId },
    });
    await interruptedJob;
    companion.close(1000);
    const interrupted = await readJson<ToolCallBody>(await interruptedCall);
    assert.equal(interrupted.result.isError, true);
    assert.match(interrupted.result.content[0]?.text ?? "", /not retried/);
    await browser("/bridge/disconnect");
  } finally {
    for (const socket of sockets) if (socket.readyState === 1) socket.close(1000);
    await mf.dispose();
  }
});
