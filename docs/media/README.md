# README media

Captured locally on 2026-12-14 using the real Jiji MCP server factory and synthetic fixtures only.

- `offline-demo.gif`: actual MCP SDK stdio client handshake, `tools/list` (21 tools) and one read-only `jiji_search` call. The terminal prints a compact summary of the returned fixture data.
- `inspector-tools.png`: MCP Inspector v2.13.0 listing the local server's tools.
- `inspector-search.png`: actual Inspector `jiji_search` result showing a synthetic solar panel listing priced at 25,000 NGN.

The temporary capture harness follows the dependency-injection approach in `tests/helpers/mcp.ts` and `tests/server.test.ts`. It imports `createServer`, injects a fake request/client, replaces global `fetch` with a throwing function, and connects `StdioServerTransport`. No vendor client, credentials, companion browser, real account or provider endpoint is used. The synthetic data is illustrative, not live Jiji marketplace data.

Inspector was started with `npx @modelcontextprotocol/inspector@2.13.0 node --import tsx scripts/media/fixture-server.mjs`, bound to loopback with browser auto-open disabled. A clean Playwright Chromium context connected the fixture server, opened Tools and executed `jiji_search`. Screenshots contain only its viewport.

Terminal capture: `asciinema rec --window-size 96x40` (asciicast v2), rendered with `agg --font-size 13 --theme github-dark --fps-cap 5 --idle-time-limit 2`. Blue lines label the capture-client command. The original temporary harnesses are now committed under `scripts/media/` with repository-relative paths; they are not installed commands. Every GIF frame and both PNGs were visually inspected. No personal data, desktop content or paid API calls are included.

The yellow ⚠ icons in `inspector-tools.png` are Inspector 2.13.0's
**schema portability warnings** for tool input/output JSON schemas. Select a
tool in Inspector to view the individual findings. They are separate from the
fixture tool-call result and do not indicate a live marketplace connection.

To reproduce from the repository root (Node 22+):

```sh
npm ci
node scripts/media/capture-client.mjs
npm install --prefix scripts/media
npx --prefix scripts/media playwright install chromium
```

Run Inspector with the pinned command above, browser auto-open disabled, and
loopback-only listeners. Use port 6274 for Jiji or 6284 for Felicity; configure
its stdio command as `node --import tsx scripts/media/fixture-server.mjs`.
Then run `node scripts/media/capture-ui.mjs`. The UI helper expects Inspector's
server connection screen and writes only the browser viewport. Inspector UI
changes may require updating selectors; the fixture client is independent of it.

For the terminal recording, run `asciinema rec --window-size 96x40 --command
'sh scripts/media/record.sh' offline-demo.cast` as one shell command, then render
with the `agg` flags above. Tooling installation needs network access; fixture
execution disables application `fetch` and uses no credentials or provider API.
Review every frame and screenshot before committing regenerated media.
