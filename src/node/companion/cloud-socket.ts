import WebSocket from "ws";
import { errorMessage } from "../../lib/errors.js";
import { asRecord, toText } from "../../lib/json.js";

const MAX_PAYLOAD_BYTES = 7 * 1024 * 1024;
const SEEN_JOB_LIMIT = 256;

export interface CloudSessionOptions {
  origin: string;
  identity: string;
  signal?: AbortSignal;
  /** Executes one relayed companion message. */
  action: (message: unknown) => Promise<unknown>;
  onConnected?: () => void;
  /** Overrides `<origin as wss>/bridge/socket` (tests). */
  endpoint?: string;
  heartbeatMs?: number;
}

/** Rejection reason when the cloud closes this socket for a newer companion. */
export class CompanionReplacedError extends Error {
  readonly code = "COMPANION_REPLACED";
}

/**
 * Runs one cloud relay session until the socket closes or `signal` aborts.
 * Jobs are executed one at a time and deduplicated by id; a lost response is
 * never resent and an operation is never rerun.
 *
 * The identity is sent only in the upgrade header, never in a URL or log.
 */
export function runCloudSession({
  origin,
  identity,
  signal,
  action,
  onConnected,
  endpoint,
  heartbeatMs = 30000,
}: CloudSessionOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const url = endpoint || origin.replace(/^https:/, "wss:") + "/bridge/socket";
    const ws = new WebSocket(url, {
      headers: { Authorization: "Bearer " + identity },
      followRedirects: false,
      handshakeTimeout: 20000,
      maxPayload: MAX_PAYLOAD_BYTES,
    });
    let ready = false,
      alive = true,
      finished = false,
      queue = Promise.resolve(),
      heartbeat: ReturnType<typeof setInterval> | undefined;
    const seen = new Set<string>();
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      clearInterval(heartbeat);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => {
      ws.terminate();
      finish();
    };
    signal?.addEventListener("abort", abort, { once: true });
    ws.on("open", () => {
      heartbeat = setInterval(() => {
        if (!alive) {
          ws.terminate();
          return;
        }
        alive = false;
        ws.ping(); // Protocol ping/pong does not wake the hibernating Object.
      }, heartbeatMs);
      heartbeat.unref();
    });
    ws.on("pong", () => {
      alive = true;
    });
    ws.on("message", (data: WebSocket.RawData) => {
      let message: Record<string, unknown>;
      try {
        message = asRecord(JSON.parse(toText(data)));
      } catch {
        ws.close(1008, "Invalid message");
        return;
      }
      if (message.type === "ready" && message.protocol === 1) {
        ready = true;
        onConnected?.();
        return;
      }
      const job = asRecord(message.job);
      if (!ready || message.type !== "job" || !message.job || typeof job.id !== "string") {
        ws.close(1008, "Invalid job");
        return;
      }
      const id = job.id;
      if (seen.has(id)) return;
      seen.add(id);
      if (seen.size > SEEN_JOB_LIMIT) {
        const oldest = seen.values().next();
        if (!oldest.done) seen.delete(oldest.value);
      }
      queue = queue
        .then(async () => {
          if (finished || signal?.aborted) return;
          let result: unknown;
          try {
            result = await action(job.request || job);
          } catch (error) {
            result = { error: errorMessage(error).slice(0, 500) };
          }
          // A lost response is never resent and the operation is never rerun.
          // `finished` is flipped by socket callbacks while this job was awaiting.
          // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
          if (!finished && !signal?.aborted && ws.readyState === WebSocket.OPEN) {
            const response = JSON.stringify({ type: "result", id, result });
            if (new TextEncoder().encode(response).byteLength > MAX_PAYLOAD_BYTES)
              ws.send(
                JSON.stringify({
                  type: "result",
                  id,
                  result: { error: "Browser response too large" },
                }),
              );
            else ws.send(response);
          }
        })
        .catch(() => {
          ws.close(1011, "Response delivery failed");
        });
    });
    ws.on("error", () => {
      ws.terminate();
      finish(new Error("Cloud WebSocket connection failed."));
    });
    ws.on("close", (code: number) => {
      if (signal?.aborted) {
        finish();
        return;
      }
      finish(
        code === 4001
          ? new CompanionReplacedError("Another companion replaced this connection.")
          : new Error("Cloud WebSocket disconnected."),
      );
    });
  });
}
