import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import net, { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vitest";
import type { CompanionMessage } from "../src/services/companion.js";
import { bridgeRequest } from "../src/node/local-bridge.js";

interface PlanView {
  id: string;
  state: string;
  operation?: string;
  approval_url: string;
}

const freePort = async (): Promise<number> => {
  const probe = net.createServer();
  await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  return port;
};

test("extension-free companion has a private socket and rejects cross-site approval", async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), "jiji-companion-test-"));
  const socket = path.join(tmp, "bridge.sock");
  const port = await freePort();
  await writeFile(path.join(tmp, "config.json"), JSON.stringify({ cloudEnabled: false, port }));
  const companion = spawn(
    process.execPath,
    ["--import", "tsx", new URL("../src/node/companion/main.ts", import.meta.url).pathname],
    { env: { ...process.env, JIJI_MCP_SOCKET: socket }, stdio: ["pipe", "pipe", "pipe"] },
  );
  const ask = async <T>(m: CompanionMessage) => (await bridgeRequest(m, socket)) as T;
  try {
    await new Promise<void>((resolve, reject) => {
      let text = "";
      companion.stderr.on("data", (c: Buffer) => {
        text += String(c);
        if (text.includes("Jiji companion ready")) resolve();
      });
      companion.on("exit", (code) => reject(new Error("Companion exited " + String(code))));
    });
    assert.equal((await stat(socket)).mode & 0o777, 0o600);
    const status = await ask<{ extension_required: boolean; browser_open: boolean }>({
      action: "status",
    });
    assert.equal(status.extension_required, false);
    assert.equal(status.browser_open, false);
    const accountPlan = await ask<PlanView>({
      action: "prepare_action",
      operation: "save_search",
      parameters: { search_params: { query: "example router" } },
      purpose: "Verify local approval preparation only",
    });
    assert.equal(accountPlan.state, "pending");
    assert.equal(accountPlan.operation, "save_search");
    assert.equal((await ask<{ browser_open: boolean }>({ action: "status" })).browser_open, false);
    // The socket protocol has no approve action: only the owner's page can approve.
    const approveViaSocket = {
      action: "approve",
      id: accountPlan.id,
    } as unknown as CompanionMessage;
    await assert.rejects(bridgeRequest(approveViaSocket, socket), /Unsupported/);

    const origin = "http://127.0.0.1:" + String(port);
    const page = await fetch(origin);
    const cookie = page.headers.get("set-cookie")?.split(";")[0] ?? "";
    const html = await page.text();
    const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";
    assert.match(html, /NO BROWSER EXTENSION REQUIRED/);
    const blocked = await fetch(origin + "/api/pair", {
      method: "POST",
      headers: { Origin: "https://evil.example", Cookie: cookie },
      body: new URLSearchParams({ csrf }),
    });
    assert.equal(blocked.status, 403);
    const noCookie = await fetch(origin + "/api/pair", {
      method: "POST",
      headers: { Origin: origin },
      body: new URLSearchParams({ csrf }),
    });
    assert.equal(noCookie.status, 403);
    const plan = await ask<PlanView>({
      action: "prepare_message",
      plan: {
        seller: "Example seller",
        title: "Router",
        listing_url: "https://jiji.ng/example.html",
        chat_url: "/profile-messages/7_12",
        message: "Is it still available?",
      },
    });
    assert.equal(plan.state, "pending");
    assert.match(plan.approval_url, /\/approve\//);
    const approve = await fetch(origin + "/api/approve/" + plan.id, {
      method: "POST",
      headers: { Origin: "https://evil.example", Cookie: cookie },
      body: new URLSearchParams({ csrf }),
    });
    assert.equal(approve.status, 403);
    assert.equal((await ask<PlanView>({ action: "plan_status", id: plan.id })).state, "pending");
  } finally {
    companion.kill("SIGTERM");
    await new Promise((resolve) => companion.once("exit", resolve));
    await rm(tmp, { recursive: true, force: true });
  }
});
