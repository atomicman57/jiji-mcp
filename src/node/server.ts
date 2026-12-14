#!/usr/bin/env node
// Local stdio MCP server: tools reach the companion over its Unix socket.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "../mcp/server.js";
import { bridgeRequest } from "./local-bridge.js";

await createServer((m) => bridgeRequest(m)).connect(new StdioServerTransport());
