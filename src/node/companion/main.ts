#!/usr/bin/env node
// Extension-free companion: owns the signed-in Chrome profile, serves the
// loopback control page, the local Unix socket and (optionally) the cloud relay.
import fs from "node:fs/promises";
import path from "node:path";
import { JijiBrowser } from "../browser/driver.js";
import { runtimeDir, socketPath } from "../paths.js";
import { createActionHandler, type CompanionState } from "./actions.js";
import { CloudRelay } from "./cloud-relay.js";
import { loadConfig } from "./config.js";
import { createControlPanel } from "./control-panel.js";
import { ApprovalPlans } from "./plans.js";
import { claimSocket, createSocketServer } from "./socket-server.js";

const DEFAULT_PORT = 38473;

await fs.mkdir(runtimeDir, { recursive: true, mode: 0o700 });
await fs.chmod(runtimeDir, 0o700);
process.umask(0o077);
const config = await loadConfig();
const port = Number(config.port || DEFAULT_PORT);
const origin = `http://127.0.0.1:${port}`;
const browser = new JijiBrowser(path.join(runtimeDir, "browser-profile"));
const plans = new ApprovalPlans();
const state: CompanionState = { enabled: config.enabled !== false, cloudConnected: false };
const action = createActionHandler({ browser, plans, state, origin });
const relay = new CloudRelay(config, state, action);

const web = createControlPanel({ port, origin, config, state, browser, plans, relay, action });
await new Promise<void>((resolve, reject) => {
  web.on("error", reject);
  web.listen(port, "127.0.0.1", resolve);
});
await claimSocket(socketPath);
const server = createSocketServer(action);
await new Promise<void>((resolve, reject) => {
  server.on("error", reject);
  server.listen(socketPath, resolve);
});
await fs.chmod(socketPath, 0o600);
console.error("Jiji companion ready at " + origin);
void relay.start();

const stop = async () => {
  state.enabled = false;
  relay.stop();
  await browser.close();
  server.close();
  web.close();
  await fs.unlink(socketPath).catch(() => {});
  process.exit();
};
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
