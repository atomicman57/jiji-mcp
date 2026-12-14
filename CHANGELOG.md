# Changelog

## 0.4.0

TypeScript rewrite with no intended behaviour change for MCP clients.

- Rewrote the Worker, Durable Object, D1 storage adapter, stdio server, companion and
  Playwright driver in strict TypeScript (`strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`), split into auth / http / mcp / tools / services /
  domain / storage layers with typed errors mapped uniformly to MCP tool errors.
- Added a contract test recorded from v0.3.3 that asserts the identical tool list
  (names + JSON Schemas), server instructions and 58 tool-call results.
- Ported all existing tests to typed vitest; the Worker integration test runs the
  real `wrangler deploy --dry-run` bundle in Miniflare.
- Added ESLint (typescript-eslint strict type-checked), Prettier and GitHub Actions CI.
- Unchanged: tool names and schemas, wrangler bindings (`MCP_STORAGE`, `BRIDGES`),
  Durable Object class `JijiBridge`, migrations, routes, cron and compatibility settings.
- Changed for operators: `wrangler.jsonc` `main` is now `src/index.ts`
  (`cloud/worker.mjs` remains as a re-export shim); the local server and companion now
  run from `dist/` — run `npm run install:companion` again after updating so agent
  configs point at `dist/node/server.js`. Reported server version is now `0.4.0`.
