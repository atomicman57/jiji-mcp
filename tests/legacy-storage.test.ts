import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { legacyOAuth, legacyRow } from "./helpers/legacy-oauth.js";

test("v0.3.3 D1 grants and DO pairing/cursors survive the upgrade", async () => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      name: "legacy",
      modules: [
        { type: "ESModule", path: "tests/helpers/legacy-worker.mjs" },
        { type: "ESModule", path: "work/cloud-build/worker.js" },
      ],
      modulesRoot: ".",
      compatibilityDate: "2026-10-01",
      compatibilityFlags: ["nodejs_compat"],
      d1Databases: ["MCP_STORAGE"],
      durableObjects: { BRIDGES: { className: "JijiBridge", useSQLite: true } },
    }),
  );
  try {
    const db = (await mf.getBindings<{ MCP_STORAGE: D1Database }>()).MCP_STORAGE;
    for (const sql of readFileSync("cloud/d1-schema.sql", "utf8")
      .split(";")
      .filter((s) => s.trim()))
      await db.prepare(sql).run();
    const user = createHash("sha256").update("synthetic-companion").digest("hex");
    const tokens = await legacyOAuth(
      db,
      user,
      { userId: user, accountAccess: false },
      ["jiji:read", "offline_access"],
      "https://jiji.test",
    );
    const ns = await mf.getDurableObjectNamespace("BRIDGES");
    const stub = ns.get(ns.idFromName(user));
    const cursor = "11111111-1111-4111-8111-111111111111";
    const pairHash = createHash("sha256").update("synthetic-pair").digest("hex");
    await legacyRow(db, "pair:" + pairHash, user);
    await stub.fetch("https://internal/__fixture", {
      method: "POST",
      body: JSON.stringify({
        pair: { hash: pairHash, expires: Date.now() + 600000 },
        ["cursor:" + cursor]: {
          path: null,
          remaining: [
            {
              id: "legacy-listing",
              title: "Legacy buffered router",
              url: "https://jiji.ng/legacy.html",
            },
          ],
          total: 1,
          pageResults: 1,
          expires: Date.now() + 600000,
        },
      }),
    });
    await mf.unsafeEvictDurableObject("legacy", "JijiBridge", { name: user });
    const rpc = async (method: string, params: unknown) => {
      const response = await mf.dispatchFetch("https://jiji.test/mcp", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + tokens.access,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      expect(response.status).toBe(200);
      return (await response.json()) as {
        result: { tools?: unknown[]; content?: { text: string }[]; isError?: boolean };
      };
    };
    expect((await rpc("tools/list", {})).result.tools).toHaveLength(21);
    const result = await rpc("tools/call", {
      name: "jiji_next_page",
      arguments: { cursor, limit: 1 },
    });
    expect(result.result.isError).toBeUndefined();
    expect(result.result.content?.[0]?.text).toContain("Legacy buffered router");
    const consumed = await stub.fetch("https://internal/consume", {
      method: "POST",
      body: JSON.stringify({ codeHash: pairHash }),
    });
    expect(await consumed.json()).toEqual({ ok: true });
    expect(
      await (
        await stub.fetch("https://internal/consume", {
          method: "POST",
          body: JSON.stringify({ codeHash: pairHash }),
        })
      ).json(),
    ).toEqual({ ok: false });
  } finally {
    await mf.dispose();
  }
});
