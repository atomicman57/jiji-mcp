import assert from "node:assert/strict";
import type { BrowserContext, Page } from "playwright";
import { test } from "vitest";
import { JijiBrowser } from "../src/node/browser/driver.js";
import { fake } from "./helpers/fakes.js";

test("a closed Jiji tab reports closed and sign-in opens a replacement", async () => {
  const browser = new JijiBrowser("unused-test-profile");
  const visits: string[] = [];
  let foregrounded = false;
  const closed = fake<Page>({ isClosed: () => true });
  const replacement = fake<Page>({
    isClosed: () => false,
    goto: (url: string) => {
      visits.push(url);
      return Promise.resolve(null);
    },
    bringToFront: () => {
      foregrounded = true;
      return Promise.resolve();
    },
  });
  browser.page = closed;
  browser.context = fake<BrowserContext>({
    pages: () => [closed],
    newPage: () => Promise.resolve(replacement),
  });
  assert.equal((await browser.status()).browser_open, false);
  assert.equal((await browser.login()).opened, true);
  assert.deepEqual(visits, ["https://jiji.ng/", "https://jiji.ng/login.html"]);
  assert.equal(foregrounded, true);
  assert.equal(browser.page, replacement);
});

test("recovery preserves an existing sign-in provider page", async () => {
  const browser = new JijiBrowser("unused-test-profile");
  const provider = fake<Page>({ isClosed: () => false });
  const closed = fake<Page>({ isClosed: () => true });
  browser.page = closed;
  browser.context = fake<BrowserContext>({
    pages: () => [closed, provider],
    newPage: () => assert.fail("must preserve the active sign-in flow"),
  });
  assert.equal(await browser.open(), provider);
});
