import os from "node:os";
import path from "node:path";

/** Unix socket shared by the stdio MCP server and the companion. */
export const socketPath =
  process.env.JIJI_MCP_SOCKET ||
  path.join(os.homedir(), "Library", "Application Support", "Jiji MCP", "bridge.sock");

/** Private runtime directory (config, browser profile, socket). */
export const runtimeDir = path.dirname(socketPath);
