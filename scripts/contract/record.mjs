// Records the observable MCP contract of the JavaScript v0.3.3 implementation:
// server info, instructions, the full tools/list payload and the result of every
// scenario call (plus the exact companion requests each call made).
// Historical recorder: run ONLY in a checkout of base commit 24f958e:
// `git switch --detach 24f958e && npm ci && node scripts/contract/record.mjs`.
// src/tools.mjs intentionally refers to that JavaScript baseline, not the port.
import { readFile, writeFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../../src/tools.mjs";
import { fakeCompanion } from "./fake-companion.mjs";

const scenarios = JSON.parse(await readFile(new URL("./scenarios.json", import.meta.url), "utf8"));
const fixed = new Set([
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "8abc051b-8410-4985-9b41-be8b41642804",
]);

let variant = "ok";
const requests = [];
const upstream = {};
const request = (m) => {
  requests.push(structuredClone(m));
  return (upstream[variant] ??= fakeCompanion(variant))(m);
};
const [a, b] = InMemoryTransport.createLinkedPair();
const server = createServer(request);
const client = new Client({ name: "contract", version: "1" });
await server.connect(a);
await client.connect(b);

const cursors = [];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const calls = [];
for (const scenario of scenarios.calls) {
  variant = scenario.upstream;
  requests.length = 0;
  const args = JSON.parse(
    JSON.stringify(scenario.arguments).replace(/"\$cursor:(\d+)"/g, (_, n) =>
      JSON.stringify(cursors[Number(n) - 1]),
    ),
  );
  const result = await client.callTool({
    name: scenario.name,
    arguments: args,
  });
  const text = JSON.stringify(result);
  for (const id of text.match(uuid) ?? [])
    if (!fixed.has(id) && !cursors.includes(id)) cursors.push(id);
  calls.push({ ...scenario, result, requests: structuredClone(requests) });
}
const normalise = (value) =>
  JSON.parse(
    JSON.stringify(value).replace(uuid, (id) =>
      fixed.has(id) ? id : `<uuid:${cursors.indexOf(id) + 1}>`,
    ),
  );
const contract = {
  recordedFrom: "jiji-browser-mcp@0.3.3 (JavaScript)",
  server: client.getServerVersion(),
  instructions: client.getInstructions(),
  tools: (await client.listTools()).tools,
  calls: normalise(calls),
};
await writeFile(
  new URL("../../tests/fixtures/mcp-contract.json", import.meta.url),
  JSON.stringify(contract, null, 2) + "\n",
);
await client.close();
await server.close();
console.log(`Recorded ${contract.tools.length} tools and ${calls.length} calls.`);
