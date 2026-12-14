const fixtureEmail = ["owner", "example.test"].join(String.fromCharCode(64));
import { test } from "vitest";
import assert from "node:assert/strict";
import { buildRead, buildAction, featureMap, workflows } from "../src/domain/catalog.js";
import type { BrowserContext, Page } from "playwright";
import { JijiBrowser, type CatalogRequest } from "../src/node/browser/driver.js";
import type { Plan } from "../src/node/companion/plans.js";
import type { FetchResult } from "../src/services/companion.js";
import { fake } from "./helpers/fakes.js";

/** Runs page.evaluate callbacks in-process, as if inside jiji.ng. */
const inPagePage = () =>
  Promise.resolve(
    fake<Page>({
      evaluate: (fn: (arg: unknown) => unknown, arg: unknown) => Promise.resolve(fn(arg)),
    }),
  );
const setGlobal = (name: "fetch" | "location", value: unknown) =>
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
interface ScrubbedBody {
  name?: string;
  email?: string;
  fields: {
    owner_only?: boolean;
    selected_contact_required?: boolean;
    value?: string;
  }[];
  adverts: { title: string }[];
  results: { advert: { show_contact_on: boolean } }[];
}
test("catalog separates account reads, owner-approved changes and sensitive handoffs", () => {
  const c = featureMap();
  assert.ok(c.read_resources.some((x) => x.name === "order"));
  assert.ok(c.owner_approved_actions.some((x) => x.name === "publish_advert"));
  for (const name of ["password", "identity", "delete_account", "balance", "orders", "pro_sales"])
    assert.equal((workflows as Record<string, { mode?: string }>)[name]?.mode, "owner_handoff");
  for (const name of ["pay", "withdraw", "change_password", "delete_account"])
    assert.throws(() => buildAction(name, {}), /Unknown action/);
  assert.match(buildRead("order", { guid: "abcdefgh12345678" }).path, /delivery\/order-info/);
  assert.throws(() => buildRead("order", { guid: "https://evil.example" }));
  assert.throws(() => buildRead("personal_details", { next_url: "https://evil.example" }));
});
test("action bodies are fixed and reject credentials, paid packages and prototype keys", () => {
  const follow = buildAction("follow_seller", { id: 7 });
  assert.deepEqual(follow.body, { user_id: 7, is_follow: true });
  assert.equal(follow.method, "POST");
  for (const details of [
    { password: "x" },
    { nested: { access_token: "x" } },
    { paid_package: 3 },
    JSON.parse('{"__proto__":{"x":true}}') as Record<string, unknown>,
  ])
    assert.throws(() => buildAction("update_business", { details }));
  assert.throws(() => buildAction("follow_seller", { id: "../other" }));
});
test("catalog responses strip credentials before leaving the browser", async () => {
  const driver = new JijiBrowser("/unused-test-profile");
  driver.jijiPage = inPagePage;
  const oldFetch = globalThis.fetch,
    oldLocation = globalThis.location;
  setGlobal("location", { origin: "https://jiji.ng" });
  setGlobal("fetch", async (path: string, options: RequestInit) => {
    await Promise.resolve();
    assert.equal(options.credentials, "include");
    assert.equal(path, "/api_web/v1/profile/contact-details.json");
    return Response.json({
      name: "Example",
      token: "private-token",
      session: { secret: "private-session" },
      email: fixtureEmail,
      nested: { password: "private-password" },
      fields: [{ name: "otp", value: "private-code" }],
    });
  });
  try {
    const result = await driver.readResource("personal_details", {});
    const text = JSON.stringify(result);
    const body = result.body as ScrubbedBody;
    assert.equal(body.name, "Example");
    assert.ok(!text.includes("private-"));
    assert.equal(body.fields[0]?.owner_only, true);
  } finally {
    setGlobal("fetch", oldFetch);
    setGlobal("location", oldLocation);
  }
});
test("account research omits embedded seller contacts but preserves owner details", async () => {
  const driver = new JijiBrowser("/unused-test-profile");
  driver.jijiPage = inPagePage;
  const oldFetch = globalThis.fetch,
    oldLocation = globalThis.location;
  setGlobal("location", { origin: "https://jiji.ng" });
  setGlobal("fetch", () =>
    Promise.resolve(
      Response.json({
        adverts: [
          {
            user_phone: "+2348000000000",
            phoneNumber: "08000000000",
            title: "Example",
          },
        ],
        results: [{ advert: { phone: "08000000000", show_contact_on: true } }],
        link: "https://wa.me/2348000000000",
        fields: [{ name: "phone", value: "08000000000" }],
        email: fixtureEmail,
      }),
    ),
  );
  try {
    for (const resource of ["saved_adverts", "chat_rooms"]) {
      driver.lastRequest = 0;
      const body = (await driver.readResource(resource, {})).body as ScrubbedBody;
      assert.equal(body.adverts[0]?.title, "Example");
      assert.equal(body.results[0]?.advert.show_contact_on, true);
      assert.equal(body.fields[0]?.selected_contact_required, true);
      assert.ok(!JSON.stringify(body).includes("8000000000"));
      assert.ok(!JSON.stringify(body).includes(fixtureEmail));
    }
    driver.lastRequest = 0;
    const body = (await driver.readResource("personal_details", {})).body as ScrubbedBody;
    assert.equal(body.email, fixtureEmail);
    assert.equal(body.fields[0]?.value, "08000000000");
  } finally {
    setGlobal("fetch", oldFetch);
    setGlobal("location", oldLocation);
  }
});
test("advert approval preserves create vs edit and refuses changed draft identity", async () => {
  const browser = new JijiBrowser("/unused-test-profile");
  const calls: string[] = [];
  browser.readResource = (name: string): Promise<FetchResult> => {
    calls.push(name);
    return Promise.resolve({
      status: 200,
      body:
        name === "advert_category_fields"
          ? {
              fields: [{ name: "title" }, { name: "description" }, { name: "price" }],
            }
          : {
              params: {
                advert_id: 12,
                modify_advert_url: "/api_web/v1/item/modify/12.json",
              },
              fields: [{ name: "title" }],
            },
    });
  };
  const prepared = await browser.prepareAdvert({
    category_id: 3,
    region_id: 4,
    fields: { title: "Example", description: "Example listing", price: 100 },
  });
  assert.equal(prepared.parameters.editing, false);
  browser.catalogRequest = (request: CatalogRequest) => {
    assert.equal(request.method, "POST");
    assert.match(request.path, /modify\/12/);
    return Promise.resolve({ status: 200, body: { status: "ok" } });
  };
  assert.equal((await browser.executeAdvert(prepared.parameters)).submitted, true);
  assert.ok(!calls.includes("advert_edit_form"));
  await assert.rejects(
    browser.prepareAdvert({ ...prepared.parameters, advert_id: 13 }),
    /form changed/,
  );
  await assert.rejects(
    browser.prepareAdvert({
      category_id: 3,
      region_id: 4,
      fields: { title: "Example", paid_package: 7 },
    }),
    /payment authorization/,
  );
});
test("checking login status cannot redirect an active sign-in provider", async () => {
  const browser = new JijiBrowser("/unused-test-profile");
  browser.context = fake<BrowserContext>({});
  browser.page = fake<Page>({
    url: () => "https://accounts.google.com/signin",
    isClosed: () => false,
  });
  const state = await browser.status();
  assert.equal(state.login_in_progress, true);
  assert.equal(state.signed_in, false);
});

test("native offers require the approved listing and a confirmed Jiji response", async () => {
  const browser = new JijiBrowser("/unused-test-profile");
  const plan = fake<Plan>({
    chat_url: "/profile-messages/7_12",
    listing_url: "https://jiji.ng/example.html",
    offer_amount: 100,
    message: "",
  });
  let matching = false,
    calls = 0;
  browser.go = () =>
    Promise.resolve(
      fake<Page>({
        locator: (selector: string) =>
          selector.startsWith("a[")
            ? {
                evaluateAll: () => Promise.resolve(matching ? [{ url: plan.listing_url }] : []),
              }
            : { waitFor: () => Promise.resolve() },
      }),
    );
  browser.catalogRequest = (request: CatalogRequest) => {
    calls++;
    const body = request.body as {
      make_an_offer: number;
      client_msg_id: string;
    };
    assert.equal(request.path, "/api_web/v1/chat/room/7_12.json");
    assert.equal(body.make_an_offer, 100);
    assert.match(body.client_msg_id, /^[a-f0-9-]+$/);
    return Promise.resolve({ status: 200, body: { status: "ok" } });
  };
  await assert.rejects(browser.send(plan), /does not match/);
  assert.equal(calls, 0);
  matching = true;
  assert.equal((await browser.send(plan)).sent, true);
  browser.catalogRequest = () => Promise.resolve({ status: 200, body: { status: "error" } });
  await assert.rejects(browser.send(plan), /did not confirm/);
});
test("saved-search and history changes use mapped approval actions", () => {
  assert.deepEqual(
    buildAction("save_search", {
      search_params: { query: "router", region_id: 3 },
    }).body,
    { search_params: { query: "router", region_id: 3 } },
  );
  assert.deepEqual(buildAction("unsubscribe_search", { id: 12 }).body, {
    user_search_id: 12,
  });
  assert.equal(buildAction("clear_recently_viewed").method, "DELETE");
  assert.match(
    buildRead("order", { guid: "12345678-1234-1234-1234-123456789abc" }).path,
    /order-info/,
  );
});
