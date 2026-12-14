import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const c = new Client({ name: "offline-demo", version: "1.0" });
await c.connect(
  new StdioClientTransport({
    command: "node",
    args: ["--import", "tsx", fileURLToPath(new URL("./fixture-server.mjs", import.meta.url))],
    stderr: "pipe",
  }),
);
console.log("Offline fixture server connected. Network access disabled.");
const { tools } = await c.listTools();
console.log(`\nMCP tools/list: ${tools.length} tools`);
for (const t of tools) console.log("  " + t.name);
await new Promise((r) => setTimeout(r, 2000));
const name = process.argv[2] || "jiji_search";
console.log(`\nMCP tools/call: ${name}`);
const result = await c.callTool({
  name,
  arguments: name === "jiji_search" ? { query: "solar panel" } : {},
});
if (result.isError) throw new Error(JSON.stringify(result));
for (const b of result.content ?? [])
  if (b.type === "text") {
    const data = JSON.parse(b.text);
    console.log("Result summary (fixture data):");
    console.log(
      JSON.stringify(
        name === "jiji_search"
          ? {
              total: data.total,
              results: data.results.map((x) => ({ title: x.title, price_ngn: x.price_ngn })),
              returned: data.returned,
            }
          : data,
        null,
        2,
      ),
    );
  }
await c.close();
