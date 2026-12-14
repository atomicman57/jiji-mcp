import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { SearchCursor } from "../domain/pagination.js";
import { validatePath } from "../domain/protocol.js";
import type { Env } from "../env.js";
import { json } from "../http/responses.js";
import { CompanionError, PermissionDeniedError, ValidationError } from "../lib/errors.js";
import { asRecord, toText } from "../lib/json.js";
import { createServer } from "../mcp/server.js";
import {
  accountFeatureActions,
  companionActions,
  type CompanionMessage,
} from "../services/companion.js";
import { matchesSocket, socketConnectionId } from "./socket-identity.js";

/** Header the outer Worker sets from the OAuth grant (never from the client). */
export const ACCOUNT_ACCESS_HEADER = "X-Jiji-Account-Access";

const COMPANION_TAG = "companion";
const PROTOCOL = 1;
const JOB_TIMEOUT_MS = 25_000;
const MAX_PENDING = 20;
const MAX_JOB_BYTES = 262_144;
const MAX_BUFFERED_BYTES = 1_048_576;
const MAX_RESULT_BYTES = 7 * 1024 * 1024;
const CURSOR_PREFIX = "cursor:";
const PAIRING_TTL_MS = 600_000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 6;

interface Job {
  id: string;
  action: CompanionMessage["action"];
  request: CompanionMessage;
}

interface Pending {
  resolve(value: unknown): void;
  reject(reason: Error): void;
  timer: ReturnType<typeof setTimeout>;
  /** Socket the job was sent on; results from any other socket are ignored. */
  connectionId?: string;
}

interface PairingRecord {
  hash: string;
  expires: number;
}

const byteLength = (s: string) => new TextEncoder().encode(s).byteLength;

/**
 * One Object per companion installation (`idFromName(sha256(token))`), plus
 * rate-limit buckets (`limit:<sha256(ip)>`). It owns the companion's
 * hibernating WebSocket, relays MCP tool requests to it as jobs, persists
 * search cursors and holds the one-time pairing code.
 *
 * Results are delivered at most once: a lost socket fails its pending jobs and
 * late or foreign results are dropped, so an operation is never replayed.
 */
export class JijiBridge implements DurableObject {
  private jobs: Job[] = [];
  private readonly pending = new Map<string, Pending>();
  private readonly cursors = new Map<string, SearchCursor>();

  constructor(
    private readonly state: DurableObjectState,
    readonly env: Env,
  ) {
    void state.blockConcurrencyWhile(async () => {
      const rows = await state.storage.list<SearchCursor>({ prefix: CURSOR_PREFIX, limit: 100 });
      for (const [key, value] of rows) {
        if (value.expires > Date.now()) this.cursors.set(key.slice(CURSOR_PREFIX.length), value);
        else await state.storage.delete(key);
      }
    });
  }

  private connectedSocket(): WebSocket | undefined {
    return this.state.getWebSockets(COMPANION_TAG).find((ws) => ws.readyState === 1);
  }

  async fetch(req: Request): Promise<Response> {
    const p = new URL(req.url).pathname;
    if (p === "/connect") return this.acceptCompanion(req);
    if (p === "/status")
      return json({ connected: !!this.connectedSocket(), transport: "hibernating-websocket" });
    if (p === "/mcp") return this.mcp(req);
    const b = asRecord(await req.json());
    switch (p) {
      case "/limit":
        return json({ allowed: await this.takeRateLimitToken() });
      case "/pair":
        await this.state.storage.put<PairingRecord>("pair", {
          hash: String(b.codeHash),
          expires: Date.now() + PAIRING_TTL_MS,
        });
        return json({ ok: true });
      case "/consume": {
        const ok = await this.consumePairingCode(b.codeHash);
        return json({ ok }, ok ? 200 : 401);
      }
      case "/poll":
        return json({ error: "Companion upgrade required; connect through /bridge/socket" }, 426);
      case "/result":
        return json({ error: "Use the authenticated companion WebSocket" }, 426);
      case "/disconnect":
        this.disconnect();
        return json({ ok: true });
      default:
        return json({ error: "Not found" }, 404);
    }
  }

  /** Accepts the companion's WebSocket, replacing any earlier one. */
  private acceptCompanion(req: Request): Response {
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return json({ error: "Upgrade required" }, 426);
    // Only the authenticated outer Worker can address this installation's Object.
    for (const old of this.state.getWebSockets(COMPANION_TAG))
      old.close(4001, "Companion replaced");
    const { 0: client, 1: server } = new WebSocketPair();
    this.state.acceptWebSocket(server, [COMPANION_TAG]);
    server.serializeAttachment({ protocol: PROTOCOL, connectionId: crypto.randomUUID() });
    server.send(JSON.stringify({ type: "ready", protocol: PROTOCOL }));
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Serves one stateless MCP request; tool calls become companion jobs. */
  private async mcp(req: Request): Promise<Response> {
    const accountAccess = req.headers.get(ACCOUNT_ACCESS_HEADER) === "1";
    const beforeCursors = new Map(
      [...this.cursors].map(([key, value]) => [key, JSON.stringify(value)]),
    );
    const server = createServer((m) => this.relay(m, accountAccess), { cursors: this.cursors });
    // Stateless (no session id generator): one transport per HTTP request.
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(req);
    } finally {
      // Timers exist only while real requests run. Pagination must survive idle eviction.
      for (const [key, value] of this.cursors)
        if (beforeCursors.get(key) !== JSON.stringify(value))
          await this.state.storage.put(CURSOR_PREFIX + key, value);
      for (const key of beforeCursors.keys())
        if (!this.cursors.has(key)) await this.state.storage.delete(CURSOR_PREFIX + key);
      await transport.close();
      await server.close();
    }
  }

  /** Answers locally where possible, otherwise queues a job for the companion. */
  private relay(m: CompanionMessage, accountAccess: boolean): Promise<unknown> {
    if (accountFeatureActions.includes(m.action) && !accountAccess)
      return Promise.reject(
        new PermissionDeniedError(
          "Account-feature access has not been granted. Reconnect this agent and explicitly enable account features on the consent page. Existing listing/chat access remains available.",
        ),
      );
    if (m.action === "status" && !this.connectedSocket())
      return Promise.resolve({
        connected: false,
        message: "Cloud bridge heartbeat; Jiji login stays in Chrome.",
      });
    if (m.action === "login")
      return Promise.resolve({
        message:
          "Open https://jiji.ng/login.html in Chrome on the computer running your bridge. Login cannot be completed in an agent chat.",
      });
    if (!companionActions.includes(m.action))
      return Promise.reject(new ValidationError("Unsupported companion action."));
    try {
      if (m.action === "fetch") validatePath(m.path);
    } catch (error) {
      return Promise.reject(error as Error);
    }
    if (!this.connectedSocket())
      return Promise.reject(
        new CompanionError(
          "Browser bridge offline. Connect the Jiji MCP companion on your computer.",
        ),
      );
    if (this.pending.size >= MAX_PENDING)
      return Promise.reject(new CompanionError("Browser bridge busy."));
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.jobs = this.jobs.filter((j) => j.id !== id);
        reject(new CompanionError("Browser request timed out. Check your Jiji tab."));
      }, JOB_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.jobs.push({ ...m, id, request: m });
      this.flush();
    });
  }

  private flush(): void {
    const ws = this.connectedSocket();
    for (const job of this.jobs.splice(0)) {
      const pending = this.pending.get(job.id);
      if (!pending) continue;
      try {
        if (!ws) throw new CompanionError("Browser bridge disconnected.");
        const message = JSON.stringify({ type: "job", job });
        if (byteLength(message) > MAX_JOB_BYTES || ws.bufferedAmount > MAX_BUFFERED_BYTES)
          throw new CompanionError("Browser bridge busy.");
        pending.connectionId = socketConnectionId(ws);
        ws.send(message);
      } catch (error) {
        clearTimeout(pending.timer);
        this.pending.delete(job.id);
        pending.reject(error as Error);
      }
    }
  }

  private async takeRateLimitToken(): Promise<boolean> {
    const now = Date.now();
    const times = ((await this.state.storage.get<number[]>("attempts")) || []).filter(
      (t) => now - t < RATE_WINDOW_MS,
    );
    const allowed = times.length < RATE_LIMIT;
    if (allowed) times.push(now);
    await this.state.storage.put("attempts", times);
    return allowed;
  }

  private consumePairingCode(codeHash: unknown): Promise<boolean> {
    return this.state.storage.transaction(async (txn) => {
      const c = await txn.get<PairingRecord>("pair");
      if (!c || c.expires < Date.now() || c.hash !== codeHash) return false;
      await txn.delete("pair");
      return true;
    });
  }

  private disconnect(): void {
    for (const ws of this.state.getWebSockets(COMPANION_TAG)) ws.close(1000, "Disconnected");
    this.jobs = [];
    for (const t of this.pending.values()) {
      clearTimeout(t.timer);
      t.reject(new CompanionError("Browser bridge disconnected."));
    }
    this.pending.clear();
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message !== "string" || byteLength(message) > MAX_RESULT_BYTES) {
      ws.close(1009, "Message too large");
      this.failSocket(ws);
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(message);
    } catch {
      ws.close(1008, "Invalid message");
      this.failSocket(ws);
      return;
    }
    const b = asRecord(body);
    const result = b.result;
    if (
      b.type !== "result" ||
      typeof b.id !== "string" ||
      !result ||
      typeof result !== "object" ||
      Array.isArray(result)
    ) {
      ws.close(1008, "Invalid result");
      this.failSocket(ws);
      return;
    }
    const pending = this.pending.get(b.id);
    if (!pending || !matchesSocket(pending.connectionId, ws)) return; // Unknown/late result: never replay an operation.
    clearTimeout(pending.timer);
    this.pending.delete(b.id);
    const error = asRecord(result).error;
    if (error) pending.reject(new CompanionError(toText(error).slice(0, 500)));
    else pending.resolve(result);
  }

  /** Fails every job sent on `ws`; they are never retried on another socket. */
  private failSocket(ws: WebSocket): void {
    for (const [id, pending] of this.pending)
      if (matchesSocket(pending.connectionId, ws)) {
        clearTimeout(pending.timer);
        this.pending.delete(id);
        pending.reject(
          new CompanionError("Browser connection lost; the operation was not retried."),
        );
      }
  }

  webSocketClose(ws: WebSocket): void {
    this.failSocket(ws);
    ws.close(1000);
  }

  webSocketError(ws: WebSocket): void {
    this.failSocket(ws);
    ws.close(1011, "Connection error");
  }
}
