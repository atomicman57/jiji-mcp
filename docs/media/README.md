# README media

Captured locally on 2026-12-14 using the real Jiji MCP server factory and synthetic fixtures only.

- `offline-demo.gif`: actual MCP SDK stdio client handshake, `tools/list` (21 tools) and one read-only `jiji_search` call. The terminal prints a compact summary of the returned fixture data.
- `inspector-tools.png`: MCP Inspector v2.13.0 listing the local server's tools.
- `inspector-search.png`: actual Inspector `jiji_search` result showing a synthetic solar panel listing priced at 25,000 NGN.

The temporary capture harness follows the dependency-injection approach in `tests/helpers/mcp.ts` and `tests/server.test.ts`. It imports `createServer`, injects a fake request/client, replaces global `fetch` with a throwing function, and connects `StdioServerTransport`. No vendor client, credentials, companion browser, real account or provider endpoint is used. The synthetic data is illustrative, not live marketplace or solar telemetry.

Inspector was started with `npx @modelcontextprotocol/inspector node --import tsx .media-demo.ts`, bound to loopback with browser auto-open disabled. A clean Playwright Chromium context connected the fixture server, opened Tools and executed `jiji_search`. Screenshots contain only its viewport.

Terminal capture: `asciinema rec --window-size 96x40` (asciicast v2), rendered with `agg --font-size 13 --theme github-dark --fps-cap 5 --idle-time-limit 2`. Blue lines label the capture-client command. The hidden-name client/server files are temporary capture harnesses, not installed commands. Every GIF frame and both PNGs were visually inspected. No personal data, desktop content or paid API calls are included.
