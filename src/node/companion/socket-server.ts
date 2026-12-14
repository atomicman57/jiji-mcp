import fs from "node:fs/promises";
import net from "node:net";
import { errorMessage } from "../../lib/errors.js";

const MAX_REQUEST_CHARS = 15000;
const IDLE_TIMEOUT_MS = 90000;

/** Refuses to start if another live companion owns the socket; removes a stale one. */
export async function claimSocket(socketPath: string): Promise<void> {
  try {
    await fs.stat(socketPath);
    const alive = await new Promise<boolean>((resolve) => {
      const c = net.createConnection(socketPath);
      c.on("connect", () => {
        c.destroy();
        resolve(true);
      });
      c.on("error", () => resolve(false));
    });
    if (alive)
      throw new Error(
        "Another bridge owns this socket. Disconnect it before starting the companion.",
      );
    await fs.unlink(socketPath);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}

/**
 * One request per connection: read until the client half-closes, run the
 * action, reply with one JSON line (`{error}` on failure).
 */
export function createSocketServer(action: (message: unknown) => Promise<unknown>): net.Server {
  return net.createServer({ allowHalfOpen: true }, (client) => {
    let raw = "";
    client.setTimeout(IDLE_TIMEOUT_MS, () => client.destroy());
    client.on("error", () => {});
    client.on("data", (c) => {
      raw += String(c);
      if (raw.length > MAX_REQUEST_CHARS) client.destroy();
    });
    client.on("end", () => {
      void (async () => {
        try {
          const result = await action(JSON.parse(raw));
          client.end(JSON.stringify(result) + "\n");
        } catch (e) {
          client.end(JSON.stringify({ error: errorMessage(e) }) + "\n");
        }
      })();
    });
  });
}
