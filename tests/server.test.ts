import assert from "node:assert/strict";
import { test } from "vitest";
import type { SearchPage } from "../src/domain/pagination.js";
import { normalize, validatePath } from "../src/domain/protocol.js";
import type { NormalizedListing } from "../src/domain/types.js";
import type { CompanionMessage } from "../src/services/companion.js";
import { connect, textOf } from "./helpers/mcp.js";

const advert = {
  guid: "abcdefgh12345678",
  title: "Router",
  url: "/ikeja/networking-products/router-abcdefgh12345678.html?tracking=1",
  price_obj: { value: 20 },
  user_id: 7,
};
const fetchPath = (m: CompanionMessage) => (m.action === "fetch" ? m.path : undefined);

test("rejects cross-origin and unsupported paths", () => {
  for (const url of [
    "https://evil.test/api_web/v1/listing",
    "//evil.test/api_web/v1/listing",
    "/api_web/v1/item/../../profile",
    "/api_web/v1/listing?redirect=evil",
    "https://x:y@jiji.ng/api_web/v1/listing",
  ])
    assert.throws(() => validatePath(url));
  assert.equal(
    validatePath("https://jiji.ng/api_web/v1/listing?crsr=abc&lsmid=123"),
    "/api_web/v1/listing?crsr=abc&lsmid=123",
  );
});

test("normalization excludes private account and contact fields", () => {
  const out = normalize(
    { ...advert, cookies: "secret" } as Parameters<typeof normalize>[0],
    {
      name: "Seller",
      phone: "private",
      user_phones: ["private"],
      start_chat_form: { secret: "x" },
    } as Parameters<typeof normalize>[1],
  );
  assert.equal(out.seller.name, "Seller");
  assert.equal(JSON.stringify(out).includes("private"), false);
  assert.equal(out.url, "https://jiji.ng/ikeja/networking-products/router-abcdefgh12345678.html");
});

test("MCP lists tools, paginates with authoritative URL, and reads details", async () => {
  const paths: (string | undefined)[] = [];
  const next = "https://jiji.ng/api_web/v1/listing?query=router&page=2&crsr=opaque&lsmid=session";
  const mcp = await connect((m) => {
    paths.push(fetchPath(m));
    return Promise.resolve({
      status: 200,
      body: fetchPath(m)?.includes("/item/")
        ? { advert, seller: { name: "Seller", phone: "hidden" } }
        : { adverts_list: { count: 2, adverts: [advert, advert] }, next_url: next },
    });
  });
  try {
    assert.equal((await mcp.client.listTools()).tools.length, 21);
    const found = await mcp.json<SearchPage>("jiji_search", { query: "router" });
    assert.equal(found.results.length, 1);
    const raw = await mcp.call("jiji_search", { query: "router" });
    assert.deepEqual(raw.structuredContent, { data: JSON.parse(textOf(raw)) as unknown });
    await mcp.json("jiji_next_page", { cursor: found.next_cursor });
    assert.equal(paths[2], new URL(next).pathname + new URL(next).search);
    const details = await mcp.json<NormalizedListing>("jiji_listing_details", {
      guid: advert.guid,
    });
    assert.equal(details.seller.name, "Seller");
    assert.equal(JSON.stringify(details).includes("hidden"), false);
  } finally {
    await mcp.close();
  }
});

test("access restrictions return actionable errors without retry", async () => {
  let count = 0;
  const mcp = await connect(() => {
    count++;
    return Promise.resolve({ status: 403 });
  });
  try {
    const r = await mcp.call("jiji_search", { query: "router" });
    assert.equal(r.isError, true);
    assert.match(textOf(r), /403/);
    assert.equal(count, 1);
  } finally {
    await mcp.close();
  }
});

test("small search limits retain every item, including the final server page", async () => {
  const adverts = Array.from({ length: 7 }, (_, index) => ({
    ...advert,
    guid: `listing0000000${index}`,
  }));
  const next = "/api_web/v1/listing?query=router&page=2&crsr=authoritative";
  for (const hasNext of [false, true]) {
    const paths: (string | undefined)[] = [];
    const mcp = await connect((m) => {
      const path = fetchPath(m);
      paths.push(path);
      return Promise.resolve({
        status: 200,
        body: {
          adverts_list: {
            count: hasNext ? 7 : 5,
            adverts: path === next ? adverts.slice(5) : adverts.slice(0, 5),
          },
          next_url: path !== next && hasNext ? next : null,
        },
      });
    });
    try {
      let result = await mcp.json<SearchPage>("jiji_search", { query: "router", limit: 2 });
      assert.equal(result.remaining_on_page, 3);
      const ids = result.results.map((a) => a.guid);
      let pages = 1;
      while (result.next_cursor) {
        assert.ok(pages++ < 5, "pagination must finish");
        result = await mcp.json<SearchPage>("jiji_next_page", {
          cursor: result.next_cursor,
          limit: 2,
        });
        ids.push(...result.results.map((a) => a.guid));
        if (ids.length <= 5)
          assert.equal(paths.length, 1, "same-page remainder needs no additional Jiji request");
      }
      assert.deepEqual(
        ids,
        adverts.slice(0, hasNext ? 7 : 5).map((a) => a.guid),
      );
      assert.equal(new Set(ids).size, ids.length);
      assert.equal(paths.length, hasNext ? 2 : 1);
      if (hasNext) assert.equal(paths[1], next);
    } finally {
      await mcp.close();
    }
  }
});

test("native attribute filters reach search, pagination and market-price samples", async () => {
  const paths: string[] = [];
  const next = "/api_web/v1/listing?query=panel&page=2&filter_attr_1484_condition=Used&crsr=opaque";
  const mcp = await connect((m) => {
    paths.push(fetchPath(m) ?? "");
    return Promise.resolve({
      status: 200,
      body: { adverts_list: { count: 1, adverts: [advert] }, next_url: next },
    });
  });
  try {
    const args = {
      query: "panel",
      category_slug: "solar-energy-products",
      filters: {
        filter_attr_1484_condition: "Used",
        filter_attr_2330_brand: ["A&B", "Example"],
      },
      region_id: 1,
    };
    const result = await mcp.json<SearchPage>("jiji_search", args);
    const url = new URL(paths[0] ?? "", "https://jiji.ng");
    assert.equal(url.searchParams.get("filter_attr_1484_condition"), "Used");
    assert.deepEqual(url.searchParams.getAll("filter_attr_2330_brand"), ["A&B", "Example"]);
    assert.equal(url.searchParams.get("region_id"), "1");
    assert.equal(url.searchParams.get("slug"), "solar-energy-products");
    assert.equal(url.searchParams.has("B"), false);
    await mcp.json("jiji_next_page", { cursor: result.next_cursor });
    assert.equal(paths[1], next);
    await mcp.json("jiji_market_prices", args);
    assert.equal(
      new URL(paths[2] ?? "", "https://jiji.ng").searchParams.get("filter_attr_1484_condition"),
      "Used",
    );
    const calls = paths.length;
    const unscoped = await mcp.call("jiji_search", {
      query: "panel",
      filters: { filter_attr_1484_condition: "Used" },
    });
    assert.equal(unscoped.isError, true);
    assert.match(textOf(unscoped), /require category_slug/);
    for (const filters of [
      { query: "override" },
      { redirect: "https://evil.test" },
      { filter_attr_1484_condition: "" },
    ])
      assert.equal((await mcp.call("jiji_search", { query: "panel", filters })).isError, true);
    assert.equal(paths.length, calls);
  } finally {
    await mcp.close();
  }
});

test("unknown cursors and changed schemas fail closed", async () => {
  const mcp = await connect(() => Promise.resolve({ status: 200, body: { unexpected: true } }));
  try {
    for (const [name, args] of [
      ["jiji_search", { query: "router" }],
      ["jiji_next_page", { cursor: "8abc051b-8410-4985-9b41-be8b41642804" }],
    ] as const)
      assert.equal((await mcp.call(name, args)).isError, true);
  } finally {
    await mcp.close();
  }
});
