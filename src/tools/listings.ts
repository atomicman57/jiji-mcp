import { z } from "zod";
import { normalize } from "../domain/protocol.js";
import { searchFields, searchPath } from "../domain/search-query.js";
import type { ListingSearchBody, NormalizedListing } from "../domain/types.js";
import { UpstreamError, ValidationError } from "../lib/errors.js";
import { defineTool } from "../mcp/tool.js";
import type { ToolContext } from "./context.js";
import { toText } from "../lib/json.js";

export const guid = z.string().regex(/^[A-Za-z0-9]{8,64}$/);
const purchasePurpose = z.string().min(10).max(300);
export const AVAILABILITY_QUESTION =
  "Is it still available? If yes, how much is it, and when can you deliver?";

export const listingDetailsTool = ({ listings }: ToolContext) =>
  defineTool({
    name: "jiji_listing_details",
    description:
      "Read full public details and seller trust signals for a listing GUID returned by search. Does not reveal seller phone numbers.",
    inputSchema: { guid },
    run: ({ guid: id }) =>
      listings.detail(id, "Jiji detail format changed or listing is unavailable."),
  });

export const compareListingsTool = ({ listings }: ToolContext) =>
  defineTool({
    name: "jiji_compare_listings",
    description:
      "Compare up to eight shortlisted listings, advertised prices, seller signals and missing information. Seller claims remain unverified.",
    inputSchema: { guids: z.array(guid).min(2).max(8) },
    run: async ({ guids }) => {
      const found: NormalizedListing[] = [];
      // Sequential on purpose: the companion rate-limits Jiji requests.
      for (const id of [...new Set(guids)]) found.push(await listings.detail(id));
      const price = (l: NormalizedListing) => (l.price_ngn ?? Infinity) as number;
      return {
        listings: found.sort((a, b) => price(a) - price(b)),
        questions: [
          "Confirm exact model, condition and included parts.",
          "Confirm delivery cost, timing and inspection/payment terms.",
          "Check warranty and returns directly with the seller.",
        ],
        notice:
          "Promoted placement and verification badges do not prove product quality or safe payment.",
      };
    },
  });

export const marketPricesTool = ({ listings }: ToolContext) =>
  defineTool({
    name: "jiji_market_prices",
    description:
      "Summarize advertised asking prices from one search page, with native category/region/price/attribute filters. Learn exact condition filter_name/value from jiji_account_data listing_filters, then sample used and new separately. These are asking prices, not completed sales or a valuation.",
    inputSchema: searchFields,
    run: async (args) => {
      const b = await listings.fetchJSON<ListingSearchBody>(searchPath(args));
      const adverts = b.adverts_list?.adverts;
      if (!Array.isArray(adverts)) throw new UpstreamError("Search response changed.");
      // One sample per seller, so a single seller cannot skew the summary.
      const seen = new Set<unknown>();
      const sampled = adverts
        .filter((a) => !seen.has(a.user_id ?? a.guid) && seen.add(a.user_id ?? a.guid))
        .map((a) => normalize(a));
      const prices = sampled
        .map((a) => a.price_ngn)
        .filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0)
        .sort((a, b) => a - b);
      const n = prices.length;
      const at = (i: number) => prices[i] ?? NaN;
      return {
        query: args.query,
        requested_filters: args.filters ?? {},
        total_matches: b.adverts_list?.count,
        sampled_sellers: sampled.length,
        priced_samples: n,
        min: n ? at(0) : null,
        median: n ? (at(Math.floor((n - 1) / 2)) + at(Math.ceil((n - 1) / 2))) / 2 : null,
        max: n ? prices.at(-1) : null,
        listings: sampled,
        notice:
          "Advertised asking-price sample from one page; not a sale valuation or evidence that these prices were paid.",
      };
    },
  });

export const sellerContactTool = ({ listings }: ToolContext) =>
  defineTool({
    name: "jiji_seller_contact",
    description:
      "Retrieve contact details for one explicitly shortlisted seller for a genuine purchase. Never use for bulk contacts or lead generation.",
    inputSchema: { guid, purchase_purpose: purchasePurpose },
    run: ({ guid: id, purchase_purpose }) => listings.contact(id, purchase_purpose),
  });

/** Converts a Nigerian seller number to international digits (234XXXXXXXXXX). */
export function nigerianWhatsAppNumber(raw: unknown): string {
  let phone = toText(raw || "").replace(/\D/g, "");
  if (phone.startsWith("0") && phone.length === 11) phone = "234" + phone.slice(1);
  if (!/^234\d{10}$/.test(phone))
    throw new ValidationError("Seller phone could not be normalized for Nigeria.");
  return phone;
}

export const whatsappHandoffTool = ({ listings }: ToolContext) =>
  defineTool({
    name: "jiji_whatsapp_handoff",
    description:
      "Prepare a handoff for WhatsApp or another authorized agent for one selected seller. Returns recipient, exact listing link and proposed availability message. Sends nothing.",
    inputSchema: { guid, purchase_purpose: purchasePurpose },
    run: async ({ guid: id, purchase_purpose }) => {
      const c = await listings.contact(id, purchase_purpose);
      const phone = nigerianWhatsAppNumber(c.phones[0]);
      const message = `${String(c.listing.url)}\n\n${AVAILABILITY_QUESTION}`;
      return {
        seller: c.listing.seller.name,
        listing: c.listing.url,
        recipient: phone,
        message,
        whatsapp_url: "https://wa.me/" + phone + "?text=" + encodeURIComponent(message),
        sent: false,
        notice:
          "A handoff package only. Do not send or share it with another agent without user authorization.",
      };
    },
  });
