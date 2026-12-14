import assert from "node:assert/strict";
import { test } from "vitest";
import type { CompanionMessage } from "../src/services/companion.js";
import { connect } from "./helpers/mcp.js";

interface Plan {
  state: string;
  message: string;
  offer_amount?: number;
}

test("seller research, contacts, inbox and message preparation route without sending", async () => {
  const seen: CompanionMessage[] = [];
  const advert = {
    guid: "abcdefgh12345678",
    id: 12,
    title: "Example router",
    url: "/ikeja/networking-products/router-abcdefgh12345678.html",
    message_url: "/profile-messages/7_12",
    price_obj: { value: 100 },
    user_id: 7,
  };
  const request = (m: CompanionMessage): Promise<unknown> => {
    seen.push(m);
    if (m.action === "prepare_message")
      return Promise.resolve({ id: "example-plan", state: "pending", sent: false, ...m.plan });
    if (m.action === "inbox")
      return Promise.resolve({
        conversations: [{ key: "a".repeat(24), seller: "Example seller" }],
      });
    if (m.action === "conversation")
      return Promise.resolve({ messages: [{ text: "Available", direction: "inbound" }] });
    if (m.action === "fetch")
      return Promise.resolve({
        status: 200,
        body: m.path.endsWith("_phone.json")
          ? { phones: ["08000000000"] }
          : m.path.includes("/item/")
            ? { advert, seller: { name: "Example seller", id: 7 } }
            : {
                adverts_list: {
                  count: 3,
                  adverts: [
                    advert,
                    { ...advert, guid: "ijklmnop12345678", price_obj: { value: 200 }, user_id: 8 },
                    { ...advert, guid: "qrstuvwx12345678", price_obj: { value: 200 }, user_id: 8 },
                  ],
                },
              },
      });
    return Promise.resolve({});
  };
  const mcp = await connect(request);
  try {
    const tools = (await mcp.client.listTools()).tools;
    assert.equal(tools.length, 21);
    assert.ok(!tools.some((t) => /approve|send_message/.test(t.name)));
    assert.equal(
      (await mcp.json<{ median: number }>("jiji_market_prices", { query: "router" })).median,
      150,
    );
    const contact = await mcp.json<{ phones: string[] }>("jiji_seller_contact", {
      guid: advert.guid,
      purchase_purpose: "Compare one shortlisted router for purchase",
    });
    assert.equal(contact.phones.length, 1);
    const handoff = await mcp.json<{ sent: boolean }>("jiji_whatsapp_handoff", {
      guid: advert.guid,
      purchase_purpose: "Purchase one shortlisted router",
    });
    assert.equal(handoff.sent, false);
    const inbox = await mcp.json<{ conversations: { key: string }[] }>("jiji_list_conversations");
    const conversation = await mcp.json<{ messages: { text: string }[] }>(
      "jiji_read_conversation",
      { key: inbox.conversations[0]?.key },
    );
    assert.equal(conversation.messages[0]?.text, "Available");
    const draft = await mcp.json<Plan>("jiji_prepare_message", { guid: advert.guid });
    assert.equal(draft.state, "pending");
    assert.match(draft.message, /Is it still available/);
    const offer = await mcp.json<Plan>("jiji_prepare_message", {
      guid: advert.guid,
      offer_amount: 90,
    });
    assert.equal(offer.state, "pending");
    assert.equal(offer.offer_amount, 90);
    assert.equal(offer.message, "");
    assert.ok(!seen.some((m) => /send|approve/.test(m.action)));
  } finally {
    await mcp.close();
  }
});
