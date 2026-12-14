import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (!fs.existsSync(path.join(root, "dist/node/server.js")))
  throw new Error("Run `npm run build:node` before installing the companion.");
const runtime = path.join(os.homedir(), "Library", "Application Support", "Jiji MCP");
fs.mkdirSync(runtime, { recursive: true, mode: 0o700 });
fs.chmodSync(runtime, 0o700);
const configPath = path.join(runtime, "config.json");
if (!fs.existsSync(configPath))
  fs.writeFileSync(
    configPath,
    JSON.stringify(
      {
        cloudOrigin: "",
        cloudEnabled: false,
        enabled: true,
      },
      null,
      2,
    ) + "\n",
    { mode: 0o600 },
  );
console.log(
  JSON.stringify(
    {
      companion_command: [process.execPath, path.join(root, "dist/node/companion/main.js")],
      control_page: "http://127.0.0.1:38473",
      extension_required: false,
      mcp: {
        command: process.execPath,
        args: [path.join(root, "dist/node/server.js")],
      },
      cloud_setup: "Set cloudOrigin, credentialHelper and cloudEnabled in " + configPath,
    },
    null,
    2,
  ),
);
