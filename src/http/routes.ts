import { authorize } from "../auth/consent.js";
import { PAIRING_KEY_PREFIX } from "../auth/consent.js";
import type { GrantProps, WorkerEnv } from "../env.js";
import { hash, randomHex } from "../lib/crypto.js";
import { ACCOUNT_ACCESS_HEADER } from "../storage/bridge-object.js";
import { VERSION } from "../version.js";
import { bridge, callBridge, withinRateLimit } from "./bridge-client.js";
import { html, json } from "./responses.js";

const PAIRING_TTL_SECONDS = 600;
const MAX_BRIDGE_BODY_BYTES = 7 * 1024 * 1024;
const BRIDGE_JSON_ROUTES = [
  "/bridge/poll",
  "/bridge/result",
  "/bridge/disconnect",
  "/bridge/status",
];

/** What the OAuth provider adds to the execution context of API requests. */
interface ApiContext {
  props?: Partial<GrantProps>;
  auth?: { scope?: string[] };
}

/** `/mcp` (OAuth-protected): forwards to the caller's companion Object. */
export const apiHandler = {
  fetch(req: Request, _env: WorkerEnv, ctx: ExecutionContext): Promise<Response> | Response {
    // Boundary cast: OAuthProvider attaches grant props and token auth to ctx.
    const { props, auth } = ctx as unknown as ApiContext;
    if (!props?.userId || !auth?.scope?.includes("jiji:read"))
      return json({ error: "Jiji read permission required" }, 403);
    const headers = new Headers(req.headers);
    headers.set(ACCOUNT_ACCESS_HEADER, props.accountAccess === true ? "1" : "0");
    return bridge(_env, props.userId).fetch(new Request(req, { headers }));
  },
};

/** Companion-facing routes, authenticated by the installation token. */
async function bridgeRoute(req: Request, env: WorkerEnv, pathname: string): Promise<Response> {
  const socket = pathname === "/bridge/socket";
  if (socket ? req.method !== "GET" : req.method !== "POST")
    return json({ error: "Method rejected" }, 405);
  if (
    socket &&
    (req.headers.get("Upgrade")?.toLowerCase() !== "websocket" || req.headers.has("Origin"))
  )
    return json({ error: "Native WebSocket upgrade required" }, 403);
  const token = req.headers.get("Authorization")?.replace(/^Bearer /, "");
  if (!token || !/^[a-f0-9]{64}$/.test(token))
    return json({ error: "Browser installation token required" }, 401);
  // The Object is addressed by the token's hash; the token itself is never stored.
  const user = await hash(token);
  if (socket) {
    const headers = new Headers(req.headers);
    headers.delete("Authorization");
    return bridge(env, user).fetch(
      new Request("https://bridge.internal/connect", { method: "GET", headers }),
    );
  }
  if (pathname === "/bridge/pair") {
    if (!(await withinRateLimit(req, env))) return json({ error: "Too many requests" }, 429);
    const code = randomHex().slice(0, 20);
    const codeHash = await hash(code);
    await callBridge(env, user, "/pair", { codeHash });
    await env.OAUTH_KV.put(PAIRING_KEY_PREFIX + codeHash, user, {
      expirationTtl: PAIRING_TTL_SECONDS,
    });
    return json({ code, expires_in: PAIRING_TTL_SECONDS });
  }
  if (!BRIDGE_JSON_ROUTES.includes(pathname)) return json({ error: "Not found" }, 404);
  if (Number(req.headers.get("Content-Length") || 0) > MAX_BRIDGE_BODY_BYTES)
    return json({ error: "Too large" }, 413);
  return callBridge(env, user, pathname.replace("/bridge", ""), await req.json());
}

/** Everything that is not `/mcp`: consent, companion bridge, health and home page. */
export const defaultHandler = {
  fetch(req: Request, env: WorkerEnv): Promise<Response> | Response {
    const u = new URL(req.url);
    if (u.pathname === "/authorize") return authorize(req, env);
    if (u.pathname.startsWith("/bridge/")) return bridgeRoute(req, env, u.pathname);
    if (u.pathname === "/health") return json({ ok: true, version: VERSION });
    if (u.pathname === "/")
      return html(
        '<h1>Jiji MCP</h1><p>Open-source marketplace and account tools through your own Jiji browser session.</p><p>Start the extension-free companion, sign in on jiji.ng, then connect an MCP agent to <code>/mcp</code>. Use a one-time code from your companion to pair each agent.</p><p>This is an independent project, unaffiliated with Jiji.</p><a href="https://github.com/atomicman57/jiji-mcp">Source and installation</a>',
      );
    return json({ error: "Not found" }, 404);
  },
};
