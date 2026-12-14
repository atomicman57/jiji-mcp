import type { Env } from "../env.js";
import { hash } from "../lib/crypto.js";
import { asRecord } from "../lib/json.js";

/** Stub for a companion installation's (or rate-limit bucket's) Durable Object. */
export const bridge = (env: Env, id: string): DurableObjectStub =>
  env.BRIDGES.get(env.BRIDGES.idFromName(id));

/** POSTs a JSON body to an internal Durable Object route. */
export const callBridge = (env: Env, id: string, path: string, body?: unknown): Promise<Response> =>
  bridge(env, id).fetch("https://bridge.internal" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });

/** Per-IP limit of six attempts a minute (keyed by a hash, never the raw IP). */
export async function withinRateLimit(req: Request, env: Env): Promise<boolean> {
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  const r = await callBridge(env, "limit:" + (await hash(ip)), "/limit");
  return asRecord(await r.json()).allowed === true;
}
