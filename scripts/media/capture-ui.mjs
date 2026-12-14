import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
const output = await mkdtemp(join(tmpdir(), "mcp-inspector-capture-"));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1050 },
  deviceScaleFactor: 1,
});
await page.goto("http://127.0.0.1:6274");
await page.locator("input").first().check({ force: true });
await page.getByText("Tools", { exact: true }).click();
await page.getByText("jiji_search", { exact: true }).waitFor();
await page.getByRole("button", { name: "Close monitoring sidebar" }).click();
await page.waitForTimeout(800);
await page.mouse.move(700, 70);
await page.waitForTimeout(500);
await page.screenshot({ path: join(output, "inspector-tools.png") });
await page.getByText("jiji_search", { exact: true }).click();
await page.waitForTimeout(800);
await page.getByLabel("query *", { exact: true }).fill("solar panel");
await page.getByRole("button", { name: "Execute Tool", exact: true }).click();
await page.getByText("Demo solar panel", { exact: false }).first().waitFor();
await page.waitForTimeout(500);
await page.mouse.move(700, 70);
await page.screenshot({ path: join(output, "inspector-search.png") });
await browser.close();
console.log(`Viewport captures written to ${output}`);
