import type { NormalizedListing } from "./types.js";

/** A server-side search cursor: remaining items on this page and/or Jiji's next page. */
export interface SearchCursor {
  path: string | undefined;
  remaining: NormalizedListing[];
  total: unknown;
  pageResults: number;
  expires: number;
}

/** Cursor id → cursor. The cloud relay persists this map in Durable Object storage. */
export type CursorStore = Map<string, SearchCursor>;

export const CURSOR_TTL_MS = 15 * 60000;
export const MAX_CURSORS = 100;

export interface SearchPage {
  total: unknown;
  results: NormalizedListing[];
  next_cursor: string | null;
  returned: number;
  page_results: number;
  remaining_on_page: number;
  note: string | undefined;
}

/**
 * Returns up to `limit` items and stores a cursor for the rest of the page or
 * for Jiji's authoritative next-page URL. Expired cursors are evicted first;
 * the oldest cursor is dropped once the store holds 100.
 */
export function pageItems(
  cursors: CursorStore,
  items: NormalizedListing[],
  total: unknown,
  path: string | undefined,
  limit: number,
  pageResults: number = items.length,
): SearchPage {
  for (const [key, c] of cursors) if (c.expires < Date.now()) cursors.delete(key);
  const remaining = items.slice(limit);
  let next_cursor: string | null = null;
  if (remaining.length || path) {
    next_cursor = crypto.randomUUID();
    const oldest = cursors.keys().next();
    if (cursors.size >= MAX_CURSORS && !oldest.done) cursors.delete(oldest.value);
    cursors.set(next_cursor, {
      path,
      remaining,
      total,
      pageResults,
      expires: Date.now() + CURSOR_TTL_MS,
    });
  }
  return {
    total,
    results: items.slice(0, limit),
    next_cursor,
    returned: Math.min(items.length, limit),
    page_results: pageResults,
    remaining_on_page: remaining.length,
    note: remaining.length
      ? "The next cursor returns the rest of this Jiji page before advancing to the next server page."
      : undefined,
  };
}
