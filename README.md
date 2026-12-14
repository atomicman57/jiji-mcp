# Jiji MCP

An independent, MIT-licensed MCP for Jiji, with **no browser extension required**. Sign in directly on Jiji in the companion's dedicated Chrome window. Codex, Claude, ChatGPT and Grokbot can share your companion through local MCP or an authenticated HTTPS relay.

![Offline Jiji MCP demo listing 21 tools and calling jiji_search against fake data](docs/media/offline-demo.gif)

Local fixture demo: the real MCP server with fake data, no provider connection or credentials.

![MCP Inspector listing 21 Jiji tools from the local fixture server](docs/media/inspector-tools.png)

![MCP Inspector result for jiji_search showing a synthetic solar panel listing priced at 25,000 NGN](docs/media/inspector-search.png)

[Media capture notes](docs/media/README.md).

This project is not affiliated with Jiji. Undocumented endpoints and page selectors can change. Version 0.4 is a behaviour-identical TypeScript rewrite of 0.3, which added a platform catalog with 73 read resources, 35 locally approved changes and 42 browser workflows. Coverage includes direct tools and owner handoffs; opening a workflow does not automate its final steps. Not every endpoint or write has been live-tested. See [FEATURES.md](FEATURES.md) and [VALIDATION.md](VALIDATION.md).

## Capabilities

| Tools                                                              | Function                                                                                                                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `jiji_open_sign_in`, `jiji_connection_status`                      | Extension-free browser login and connection status                                                                                 |
| `jiji_search`, `jiji_next_page`, `jiji_listing_details`            | Search, filters, authoritative pagination and full listing details                                                                 |
| `jiji_compare_listings`, `jiji_market_prices`                      | Compare shortlisted sellers and advertised asking prices for buying/resale research                                                |
| `jiji_seller_contact`, `jiji_whatsapp_handoff`                     | One selected seller's contacts and a WhatsApp handoff package; no automatic outreach                                               |
| `jiji_list_conversations`, `jiji_read_conversation`                | Your inbox previews and recent conversation messages                                                                               |
| `jiji_saved_listings`                                              | Read your existing saved listings                                                                                                  |
| `jiji_prepare_message`, `jiji_message_status`                      | Prepare an exact message/native price offer, review it locally, and check its outcome                                              |
| `jiji_capabilities`                                                | Discover every mapped resource, action schema and browser workflow                                                                 |
| `jiji_account_data`                                                | Read profile/business settings, adverts/forms, saved searches, notifications, feedback, orders, statistics and billing information |
| `jiji_prepare_action`, `jiji_prepare_advert`, `jiji_action_status` | Prepare exact account changes or advert submissions for local approval and inspect their outcomes                                  |
| `jiji_open_workflow`, `jiji_inspect_workflow`                      | Open mapped Jiji workflows and inspect ordinary forms; sensitive workflows remain owner handoffs                                   |

There are 21 MCP tools. There is no MCP send/approve tool. `jiji_prepare_message` returns a local approval page showing the exact seller, listing and message. Only the owner can submit that page. Each plan expires after ten minutes and can be used once. An uncertain result is not retried automatically. Payments, media uploads, identity verification and credential changes are completed directly on Jiji through owner workflows. Account changes use the same local approval boundary.

## Native category filters

For used/new, brand or type filters, first call `jiji_account_data` with `resource: "listing_filters"` and the category `slug`. Use the returned exact `filter_name` and values; attribute identifiers vary by category. Supply that category as `category_slug` when searching. Unscoped attribute filters are rejected because Jiji can silently ignore them.

For example, the verified solar-panel category supports:

```json
{
  "query": "450w solar panel",
  "category_slug": "solar-energy-products",
  "filters": {
    "filter_attr_1484_condition": "Used",
    "filter_attr_1483_type": "Solar Panels"
  },
  "limit": 8
}
```

Both `jiji_search` and `jiji_market_prices` accept category/region slugs, prices and these native filters. Values can be a string or an array for multiple selections. Pagination serves any remaining same-page results first, then follows Jiji’s returned next-page URL, retaining filters. A small limit no longer hides results from the final page. Market prices remain a one-page asking-price sample; query words such as “used” alone are not condition filters. Clients may need a tool refresh to discover the added optional inputs.

## Install (macOS)

Requires Node.js 22+ and Google Chrome.

```sh
git clone https://github.com/atomicman57/jiji-mcp.git
cd jiji-mcp
npm ci
npm run install:companion   # compiles to dist/ first
npm run companion
```

Open **http://127.0.0.1:38473**, choose **Open Jiji sign-in**, and log in directly on Jiji in the companion's Chrome window. Passwords, verification codes and cookies are never accepted by MCP tools or exported from the browser. The profile lives in a private application-data directory outside the repository. Complete any Jiji challenge manually; there is no bypass or automatic restriction retry.

The companion is a local service; keep it running during use. A browser extension, native-messaging host and exported cookie file are not needed.

## Local agents

Use the absolute paths printed by `install:companion`:

```json
{
  "mcpServers": {
    "jiji": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/jiji-mcp/dist/node/server.js"]
    }
  }
}
```

For Codex:

```toml
[mcp_servers.jiji]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/jiji-mcp/dist/node/server.js"]
```

The stdio server talks to the companion through a mode-0600 Unix socket inside a mode-0700 directory. Multiple agents can share one companion. Reload MCP discovery or restart the client after updates.

## ChatGPT, Claude and Grokbot over HTTPS

Enable the cloud relay in the application-data `config.json` printed by the installer. Set `cloudEnabled: true`, `cloudOrigin` to a trusted HTTPS server origin, and `credentialHelper` to an executable compatible with the encrypted credential-helper interface below. Restart the companion.

1. Add the hosted `/mcp` URL as a custom MCP app/connector in your agent, using OAuth.
2. On the companion control page choose **Generate pairing code**.
3. Enter that one-time code on the MCP server's connection page and approve the displayed access. To use the account catalog, explicitly enable the separate account-features checkbox. Older grants retain their earlier access until reconnected.
4. Follow **Continue to your agent**. Repeat with a fresh code for each agent.

OAuth connects an agent to your companion; Jiji sign-in happens only in the dedicated Jiji browser. Each companion/server origin has a separate random 256-bit identity. Pairing codes expire in ten minutes and are consumed once. The relay isolates users and stores no Jiji passwords or cookies. A cloud agent cannot approve a message or account change through an MCP call. Expanded private account access is recorded in the OAuth grant; a client cannot enable it with a request header.

The optional credential-helper CLI reads/writes a document named `jiji-mcp-companion` in an encrypted store. It must support `list-documents --prefix NAME` and `get-document NAME` with JSON on stdout, plus `put-document NAME` with JSON on stdin. The document contains an `identities` object keyed by HTTPS origin. The application pipes these values internally and never logs them. Local MCP tools do not need a credential helper or cloud identity.

## Self-host the relay

```sh
npx wrangler login
npx wrangler d1 create jiji-browser-mcp-storage
```

Copy `wrangler.jsonc` to `wrangler.local.jsonc`, replace its D1 database ID and initialize it with `npx wrangler d1 execute MCP_STORAGE --remote --config wrangler.local.jsonc --file cloud/d1-schema.sql`, then run:

```sh
npx wrangler deploy --config wrangler.local.jsonc --durable-objects-code-update-mode immediate
```

The Worker uses Cloudflare D1 and per-user Durable Objects, plus `@cloudflare/workers-oauth-provider`. Configure `PUBLIC_ORIGIN` for a custom domain. Companions use hibernating WebSockets; hosting usage costs and limits apply to the operator. Never commit credentials, browser profiles or personal deployment configuration.

## Architecture

```mermaid
flowchart LR
  subgraph Agents
    A1[ChatGPT / Claude / Grokbot]
    A2[Local agent<br/>Codex, Claude Desktop]
  end
  subgraph Cloudflare["Cloudflare Worker (src/index.ts)"]
    OP["OAuthProvider<br/>/authorize · /oauth/token · /register"]
    API["/mcp apiHandler"]
    DO[("JijiBridge Durable Object<br/>one per companion identity")]
    D1[("D1 MCP_STORAGE<br/>OAuth grants via D1KV")]
  end
  subgraph Mac["Your Mac"]
    STDIO["stdio MCP server<br/>dist/node/server.js"]
    COMP["Companion<br/>dist/node/companion/main.js"]
    PANEL["Control panel<br/>127.0.0.1:38473"]
    CHROME["Dedicated Chrome profile<br/>(Playwright)"]
  end
  A1 -- "OAuth + MCP over HTTPS" --> OP --> API --> DO
  OP <--> D1
  DO <-- "hibernating WebSocket<br/>/bridge/socket" --> COMP
  A2 -- stdio --> STDIO -- "Unix socket (0600)" --> COMP
  COMP --> CHROME -- "same-origin fetch" --> JIJI[(jiji.ng)]
  PANEL -- "owner approval" --> COMP
```

Both entry points register the **same** MCP tool set (`src/tools/`) against a
`CompanionRequest` function: in the cloud it is a Durable Object relay to the
companion's WebSocket, locally it is the Unix socket. Only the companion ever
touches Jiji, inside the owner's signed-in browser.

### Layering

| Layer        | Path                  | Responsibility                                                                                                      |
| ------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Worker entry | `src/index.ts`        | `fetch`/`scheduled` handlers, `OAuthProvider` wiring, exports `JijiBridge` (DO class name unchanged)                |
| Auth         | `src/auth/consent.ts` | Pairing-code consent page, scopes, expanded-access opt-in recorded in grant props                                   |
| HTTP         | `src/http/`           | Routes (`/bridge/*`, `/health`), JSON/HTML responses, DO client + rate limit                                        |
| MCP          | `src/mcp/`            | `createServer()`, `registerTool()` (JSON text + `structuredContent`, uniform error mapping)                         |
| Tools        | `src/tools/<area>.ts` | One module per tool group; zod input schemas with inferred handler types                                            |
| Services     | `src/services/`       | Typed companion message protocol, listing client                                                                    |
| Domain       | `src/domain/`         | Pure logic: path validation, normalisation, search query, pagination cursors, the account catalog                   |
| Storage      | `src/storage/`        | `JijiBridge` Durable Object, `D1KV` (KV-compatible OAuth storage on D1), socket attachments                         |
| Errors       | `src/lib/errors.ts`   | `ValidationError`, `UpstreamError`, `CompanionError`, `PermissionDeniedError`, `NotFoundError` → MCP `isError` text |
| Node runtime | `src/node/`           | stdio server, companion (control panel, socket server, cloud relay, approval plans), Playwright driver              |

The Worker build (`tsconfig.worker.json`) never sees `src/node/`; the Node build
(`tsconfig.node.json`) compiles everything to `dist/`.

### Auth flow

1. The agent registers (`/register`, dynamic client registration) and starts an
   OAuth authorization-code + PKCE flow at `/authorize`.
2. The consent page asks for a one-time pairing code generated on the
   companion's local control panel. The code (10 minutes, single use) binds the
   grant to `hash(companion identity)` — the Durable Object name.
3. `/oauth/token` issues the access token; every `/mcp` request is routed to that
   user's `JijiBridge`. Expanded account access is a grant property, never a
   request header.
4. State-changing tools only _prepare_ plans. The owner approves each plan on
   the local control panel; nothing can approve over MCP.

### Storage

| Binding           | Kind                    | Contents                                                                                                                             |
| ----------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `MCP_STORAGE`     | D1                      | `oauth_kv` table (`cloud/d1-schema.sql`) behind a KV-compatible `D1KV` adapter: OAuth clients/grants/tokens and hashed pairing codes |
| `BRIDGES`         | Durable Object (SQLite) | `JijiBridge`: companion socket, pending jobs, pairing codes, search cursors, rate limits                                             |
| cron `17 * * * *` | Scheduled               | Purges expired OAuth rows from D1                                                                                                    |

`wrangler.jsonc` keeps the v0.3 bindings, class names, migrations, compatibility
date/flags, cron and `main` path unchanged. `cloud/worker.mjs` re-exports the
TypeScript entry from `src/index.ts`.

## Development

```sh
npm ci
npm run typecheck   # worker, node and test projects (strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes)
npm run lint        # typescript-eslint (strict type-checked) + prettier --check
npm test            # vitest; bundles the Worker with `wrangler deploy --dry-run` first
npm run build       # dist/ for Node + dry-run Worker bundle in work/cloud-build (never deploys)
```

`SKIP_WORKER_BUILD=1 npm test` reuses an existing bundle. No test contacts the
network, Jiji, a seller or Cloudflare.

### Tests

- **Contract** (`tests/contract.test.ts`): `tests/fixtures/mcp-contract.json` was
  recorded from the v0.3.3 JavaScript (`scripts/contract/record.mjs`, before the
  rewrite). It holds the exact `tools/list` (names, descriptions, annotations,
  input/output JSON Schemas), server info, instructions and the results of 58
  tool calls against a scripted fake companion (success, forbidden, changed
  format, errors). The TypeScript server must reproduce all of it.
- **Worker integration** (`tests/cloud.test.ts`): Miniflare runs the real
  dry-run bundle with D1 + the Durable Object: OAuth registration, PKCE, pairing,
  per-user isolation, hibernation, expanded-access consent and code replay.
- **Unit**: catalog safety rules, D1KV, approval plans, cloud socket/recovery,
  browser lifecycle, the local socket/HTTP boundary, and `FEATURES.json`
  generation (`npm run catalog:write`).

CI (`.github/workflows/ci.yml`) runs typecheck, lint, tests and the dry-run
build on every push and pull request without secrets.

See [SECURITY.md](SECURITY.md) for trust boundaries and [FEATURES.md](FEATURES.md) for explicit coverage and gaps.

## Idle cloud transport

The companion uses an authenticated WebSocket to `/bridge/socket`. The relay accepts it through the Durable Object Hibernation API, and native protocol ping/pong keeps the connection healthy without an application heartbeat. Idle polling is retired: `/bridge/poll` returns HTTP 426 so an old companion cannot silently consume continuous runtime. Update the companion and restart its local service when deploying this relay version. Existing OAuth grants and browser sign-in are retained. Reconnect never replays an uncertain operation. Search pagination is saved in the existing Durable Object storage so it survives hibernation. No new cron, KV namespace, database, or paid plan is required.

## ChatGPT compatibility

On 2026-10-27, the web verification chat rendered Jiji tool results correctly with GPT-5.6 Sol Medium. GPT-6 returned successful connector calls but its final response displayed “This response couldn’t load.” If affected, select GPT-5.6 Sol in that Jiji chat and send a fresh request. This is an observed client workaround; it does not establish that every model has the issue. Tool results include both JSON text and a matching `structuredContent.data` payload with an output schema.

## Upgrading from 0.3.x

Run `npm ci && npm run install:companion` in the updated checkout. This builds
Node output and reinstalls the companion launcher. Point existing MCP client
launch configurations at `dist/node/server.js` (with `node` as the command),
then restart the companion and reconnect/restart your MCP clients. Existing
browser profiles, pairings, OAuth grants and stored pagination cursors retain
their on-disk formats; keep the existing data directories and cloud bindings.
