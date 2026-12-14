import { createServer } from "../../src/mcp/server.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
globalThis.fetch = async () => {
  throw new Error("Network disabled for offline demo");
};
const server = createServer(async (message) => {
  if (message.action !== "fetch") return { status: 200, body: {} };
  return {
    status: 200,
    body: {
      adverts_list: {
        count: 1,
        adverts: [
          {
            guid: "fixture000000001",
            title: "Demo solar panel",
            price_obj: { value: 25000 },
            url: "/demo/solar-panel-fixture000000001.html",
          },
        ],
      },
    },
  };
});
await server.connect(new StdioServerTransport());
