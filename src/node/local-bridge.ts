import net from "node:net";
import { CompanionError, UpstreamError } from "../lib/errors.js";
import { asRecord, toText } from "../lib/json.js";
import type { CompanionMessage } from "../services/companion.js";
import { socketPath } from "./paths.js";

const TIMEOUT_MS = 90_000;
const MAX_RESPONSE_CHARS = 8 * 1024 * 1024;

/**
 * Sends one message to the local companion over its Unix socket: write the
 * JSON line, half-close, read the whole JSON reply. `{error}` replies reject.
 */
export function bridgeRequest(message: CompanionMessage, socket = socketPath): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const client = net.createConnection(socket);
    let buffer = "";
    const fail = (e: Error) => {
      client.destroy();
      reject(e instanceof Error ? e : new UpstreamError(toText(e)));
    };
    client.setTimeout(TIMEOUT_MS, () =>
      fail(new CompanionError("Jiji browser request timed out. Open Jiji and check the bridge.")),
    );
    client.on("error", () =>
      fail(
        new CompanionError(
          "Jiji companion is disconnected. Start npm run companion, then open http://127.0.0.1:38473. No extension is needed.",
        ),
      ),
    );
    client.on("connect", () => client.end(JSON.stringify(message) + "\n"));
    client.on("data", (chunk) => {
      buffer += String(chunk);
      if (buffer.length > MAX_RESPONSE_CHARS)
        fail(new CompanionError("Browser response too large."));
    });
    client.on("end", () => {
      try {
        const r: unknown = JSON.parse(buffer);
        const error = asRecord(r).error;
        if (error) reject(new UpstreamError(toText(error)));
        else resolve(r);
      } catch (e) {
        reject(e instanceof Error ? e : new UpstreamError(toText(e)));
      }
    });
  });
}
