/**
 * Shapes of the Jiji web-client JSON the tools consume. Jiji does not publish
 * a supported API, so every field is optional and values the tools only pass
 * through are typed `unknown`.
 */
export interface JijiAttribute {
  name?: unknown;
  value?: unknown;
  unit?: unknown;
}

export interface JijiAdvert {
  guid?: string;
  id?: unknown;
  title?: unknown;
  url?: unknown;
  status?: unknown;
  message_url?: string;
  price_obj?: { value?: unknown; view?: unknown } | null;
  price_title?: unknown;
  region_item_text?: unknown;
  region_text?: unknown;
  region_name?: unknown;
  region?: unknown;
  description?: unknown;
  short_description?: unknown;
  details?: unknown;
  price_history?: unknown;
  services_info?: unknown;
  attrs?: JijiAttribute[];
  images?: (string | { url?: string })[];
  labels?: unknown[];
  paid_info?: unknown;
  user_id?: unknown;
  seller?: { user_name?: unknown };
}

export interface JijiSeller {
  id?: unknown;
  name?: unknown;
  user_response_time?: unknown;
  feedback_count?: unknown;
  labels?: unknown[];
  date_created?: unknown;
  last_seen?: unknown;
  adverts_count?: unknown;
  page_url?: unknown;
}

export interface ListingSearchBody {
  adverts_list?: { count?: unknown; adverts?: JijiAdvert[] | null };
  next_url?: string | null;
}

export interface ListingDetailBody {
  advert?: JijiAdvert;
  seller?: JijiSeller;
}

export interface SellerPhoneBody {
  phones?: unknown[];
}

export interface NormalizedListing {
  guid: string | undefined;
  title: unknown;
  url: string | null;
  status: unknown;
  chat_url: string | null;
  price_ngn: unknown;
  price_text: unknown;
  location: unknown;
  description: unknown;
  price_history: unknown;
  store_and_delivery: unknown;
  attributes: { name: unknown; value: unknown; unit: unknown }[];
  images: string[];
  seller: {
    id: unknown;
    name: unknown;
    response_time: unknown;
    feedback_count: unknown;
    labels: unknown[];
    joined: unknown;
    last_seen: unknown;
    adverts_count: unknown;
    page_url: string | null;
  };
  labels: unknown[];
  promoted: boolean;
  notice: string;
}
