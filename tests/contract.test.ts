import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/version.js";
import { fakeCompanion, type UpstreamVariant } from "./contract/fake-companion.js";
import { connect } from "./helpers/mcp.js";

interface Scenario {
  upstream: UpstreamVariant;
  name: string;
  arguments: Record<string, unknown>;
}
interface Contract {
  server: { name: string; version: string };
  instructions: string;
  tools: unknown[];
  calls: (Scenario & { result: unknown; requests: unknown[] })[];
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- caller picks T
const read = <T>(path: string): T =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;
const legacy = read<Contract>("./fixtures/mcp-contract.json");
const scenarios = read<{ calls: Scenario[] }>("../scripts/contract/scenarios.json").calls;
const pkg = read<{ version: string }>("../package.json");

const FIXED = new Set([
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "8abc051b-8410-4985-9b41-be8b41642804",
]);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

async function replay() {
  let variant: UpstreamVariant = "ok";
  const requests: unknown[] = [];
  const mcp = await connect((m) => {
    requests.push(structuredClone(m));
    return fakeCompanion(variant)(m);
  });
  const cursors: string[] = [];
  const calls = [];
  try {
    for (const scenario of scenarios) {
      variant = scenario.upstream;
      requests.length = 0;
      const args = JSON.parse(
        JSON.stringify(scenario.arguments).replace(/"\$cursor:(\d+)"/g, (_, n: string) =>
          JSON.stringify(cursors[Number(n) - 1]),
        ),
      ) as Record<string, unknown>;
      const result = await mcp.call(scenario.name, args);
      for (const id of JSON.stringify(result).match(UUID) ?? [])
        if (!FIXED.has(id) && !cursors.includes(id)) cursors.push(id);
      calls.push({ ...scenario, result, requests: structuredClone(requests) });
    }
    const normalised = JSON.parse(
      JSON.stringify(calls).replace(UUID, (id) =>
        FIXED.has(id) ? id : `<uuid:${cursors.indexOf(id) + 1}>`,
      ),
    ) as unknown;
    return {
      server: mcp.client.getServerVersion(),
      instructions: mcp.client.getInstructions(),
      // JSON round trip = the wire format (drops `undefined` members).
      tools: JSON.parse(JSON.stringify((await mcp.client.listTools()).tools)) as unknown[],
      calls: normalised,
    };
  } finally {
    await mcp.close();
  }
}

describe("MCP contract (recorded from the v0.3.3 JavaScript implementation)", async () => {
  const current = await replay();

  it("lists the identical 21 tools: names, descriptions, JSON schemas, annotations and order", () => {
    expect(current.tools).toHaveLength(21);
    expect(current.tools).toStrictEqual(legacy.tools);
  });

  it("keeps the server name and instructions; version follows package.json", () => {
    expect(current.server?.name).toBe(legacy.server.name);
    expect(current.server?.version).toBe(VERSION);
    expect(VERSION).toBe(pkg.version);
    expect(current.instructions).toBe(legacy.instructions);
  });

  it.each(legacy.calls.map((c, i) => [i, c.name, c.upstream] as const))(
    "call #%i %s (%s upstream) returns the same result and companion requests",
    (i) => {
      expect((current.calls as unknown[])[i]).toStrictEqual(legacy.calls[i]);
    },
  );
});
