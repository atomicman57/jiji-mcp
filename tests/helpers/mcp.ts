import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { CreateServerOptions } from "../../src/mcp/server.js";
import { createServer } from "../../src/mcp/server.js";
import type { CompanionRequest } from "../../src/services/companion.js";

export interface Connected {
  client: Client;
  call(name: string, args?: Record<string, unknown>): Promise<CallToolResult>;
  /** Calls a tool, asserts success and returns its parsed JSON payload. */
  json<T = Record<string, unknown>>(name: string, args?: Record<string, unknown>): Promise<T>;
  close(): Promise<void>;
}

export async function connect(
  request: CompanionRequest,
  options?: CreateServerOptions,
): Promise<Connected> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer(request, options);
  const client = new Client({ name: "test", version: "1" });
  await server.connect(a);
  await client.connect(b);
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as CallToolResult;
  return {
    client,
    call,
    async json<T>(name: string, args: Record<string, unknown> = {}) {
      const r = await call(name, args);
      const text = textOf(r);
      if (r.isError) throw new Error(`${name} failed: ${text}`);
      return JSON.parse(text) as T;
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}

export function textOf(result: CallToolResult): string {
  const first = result.content[0];
  if (first?.type !== "text") throw new Error("Expected a text result");
  return first.text;
}
