import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

/** Bindings declared in wrangler.jsonc (names are part of the deploy contract). */
export interface Env {
  /** D1 database backing OAuth grants/tokens and pairing codes (see cloud/d1-schema.sql). */
  MCP_STORAGE: D1Database;
  /** One `JijiBridge` Durable Object per companion installation (plus rate-limit buckets). */
  BRIDGES: DurableObjectNamespace;
  /** Optional canonical origin; requests for any other host are rejected. */
  PUBLIC_ORIGIN?: string;
}

/** Env after `withD1Storage`: the OAuth provider's KV interface is served from D1. */
export interface StorageEnv extends Env {
  OAUTH_KV: KVNamespace;
}

/** Env seen by our handlers: OAuthProvider injects its helpers before calling them. */
export interface WorkerEnv extends StorageEnv {
  OAUTH_PROVIDER: OAuthHelpers;
}

/** Grant properties stored by the OAuth provider and passed to the API handler. */
export interface GrantProps extends Record<string, unknown> {
  userId: string;
  accountAccess: boolean;
}
