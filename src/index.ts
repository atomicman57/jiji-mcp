/**
 * Cloudflare Worker entry: OAuth 2.1 authorization server + MCP resource
 * server relaying tool calls to the owner's browser companion.
 *
 * Exports are part of the deploy contract: the default handler, the
 * `JijiBridge` Durable Object class (wrangler `BRIDGES` binding) and `hash`.
 */
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { SCOPES } from "./auth/consent.js";
import type { Env, WorkerEnv } from "./env.js";
import { apiHandler, defaultHandler } from "./http/routes.js";
import { json } from "./http/responses.js";
import { cleanupD1Storage, withD1Storage } from "./storage/d1-kv.js";

export { JijiBridge } from "./storage/bridge-object.js";
export { hash } from "./lib/crypto.js";

const ACCESS_TOKEN_TTL_SECONDS = 3600;
const REFRESH_TOKEN_TTL_SECONDS = 30 * 86400;

export default {
  scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(cleanupD1Storage(env));
  },
  async fetch(req: Request, rawEnv: Env, ctx: ExecutionContext): Promise<Response> {
    const env = withD1Storage(rawEnv);
    const origin = env.PUBLIC_ORIGIN || new URL(req.url).origin;
    if (env.PUBLIC_ORIGIN && new URL(req.url).origin !== origin)
      return json({ error: "Host rejected" }, 403);
    const provider = new OAuthProvider<WorkerEnv>({
      apiRoute: "/mcp",
      apiHandler,
      defaultHandler,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/oauth/token",
      clientRegistrationEndpoint: "/register",
      scopesSupported: [...SCOPES],
      requiredScopes: ["jiji:read"],
      resourceMetadata: {
        resource: origin,
        authorization_servers: [origin],
        resource_name: "Jiji MCP",
      },
      accessTokenTTL: ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTTL: REFRESH_TOKEN_TTL_SECONDS,
      clientIdMetadataDocumentEnabled: true,
      allowPrivateUseRedirectUris: true,
    });
    try {
      // OAuthProvider adds OAUTH_PROVIDER to env before invoking our handlers.
      return await provider.fetch(req, env as WorkerEnv, ctx);
    } catch {
      return json(
        { error: "Connection failed. Restart sign-in or check the browser bridge." },
        400,
      );
    }
  },
} satisfies ExportedHandler<Env>;
