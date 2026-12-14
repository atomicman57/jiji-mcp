import { normalize, validatePath } from "../domain/protocol.js";
import type { ListingDetailBody, NormalizedListing, SellerPhoneBody } from "../domain/types.js";
import { UpstreamError } from "../lib/errors.js";
import { asRecord, toText } from "../lib/json.js";
import type { CompanionRequest } from "./companion.js";

export interface SellerContact {
  listing: NormalizedListing;
  phones: unknown[];
  purpose: string;
  notice: string;
}

/** Read-only access to public Jiji listings through the owner's companion. */
export interface ListingClient {
  /** Fetches a validated Jiji path and returns its JSON body (HTTP 200 only). */
  fetchJSON<B>(path: string): Promise<B>;
  /** Full listing details; `formatError` is the message for a changed/missing advert. */
  detail(guid: string, formatError?: string): Promise<NormalizedListing>;
  /** One shortlisted seller's contact numbers for a stated purchase. */
  contact(guid: string, purpose: string): Promise<SellerContact>;
}

export function createListingClient(request: CompanionRequest): ListingClient {
  async function fetchJSON<B>(path: string): Promise<B> {
    const r = asRecord(await request({ action: "fetch", path: validatePath(path) }));
    if (r.error) throw new UpstreamError(toText(r.error));
    if (r.status !== 200)
      throw new UpstreamError(
        `Jiji returned HTTP ${String(r.status)}. Open Jiji in Chrome to resolve login or access restrictions; no automatic retry was attempted.`,
      );
    return r.body as B;
  }

  async function detail(
    guid: string,
    formatError = "Listing unavailable or response changed.",
  ): Promise<NormalizedListing> {
    const b = await fetchJSON<ListingDetailBody>(`/api_web/v1/item/${guid}?webp=true`);
    if (!b.advert?.guid) throw new UpstreamError(formatError);
    return normalize(b.advert, b.seller);
  }

  async function contact(guid: string, purpose: string): Promise<SellerContact> {
    const listing = await detail(guid);
    const b = await fetchJSON<SellerPhoneBody>(`/api_web/v1/ad${guid}_phone.json`);
    if (!Array.isArray(b.phones)) throw new UpstreamError("Seller contact is unavailable.");
    return {
      listing,
      phones: b.phones.slice(0, 3),
      purpose,
      notice: "Use only for this shortlisted purchase. Do not build a contact list.",
    };
  }

  return { fetchJSON, detail, contact };
}
