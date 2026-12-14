import { z } from "zod";
import { pageItems, type CursorStore } from "../domain/pagination.js";
import { normalize, validatePath } from "../domain/protocol.js";
import { searchFields, searchPath } from "../domain/search-query.js";
import type { ListingSearchBody } from "../domain/types.js";
import { NotFoundError, UpstreamError } from "../lib/errors.js";
import { defineTool } from "../mcp/tool.js";
import type { ToolContext } from "./context.js";

const limit = z.number().int().min(1).max(20).default(8);

/** Normalises one Jiji search page (deduplicated by GUID) and pages it. */
function searchPage(cursors: CursorStore, body: ListingSearchBody, pageLimit: number) {
  const adverts = body.adverts_list?.adverts;
  if (!Array.isArray(adverts))
    throw new UpstreamError("Jiji search format changed. No results could be parsed.");
  let path: string | undefined;
  if (body.next_url) {
    path = validatePath(body.next_url);
    if (!path.startsWith("/api_web/v1/listing?"))
      throw new UpstreamError("Invalid pagination endpoint.");
  }
  const seen = new Set<string>();
  const items = adverts
    .filter((a) => a.guid && !seen.has(a.guid) && seen.add(a.guid))
    .map((a) => normalize(a));
  return pageItems(cursors, items, body.adverts_list?.count, path, pageLimit);
}

export const searchTool = ({ listings, cursors }: ToolContext) =>
  defineTool({
    name: "jiji_search",
    description:
      "Search Jiji listings with native category/region/price and attribute filters. For condition, brand or type, read jiji_account_data listing_filters for the category slug, set category_slug, and pass its exact filter_name/value in filters (a string, or an array for multiple selections). Do not guess attribute IDs or replace condition filters with query words. Follow returned cursor, never invent pagination URLs.",
    inputSchema: { ...searchFields, limit },
    run: async (args) =>
      searchPage(
        cursors,
        await listings.fetchJSON<ListingSearchBody>(searchPath(args)),
        args.limit,
      ),
  });

export const nextPageTool = ({ listings, cursors }: ToolContext) =>
  defineTool({
    name: "jiji_next_page",
    description:
      "Follow a search cursor in this connection. Returns remaining items from the current Jiji page first, then follows Jiji's next-page URL; no results are omitted by a small limit. Cursors expire after 15 minutes.",
    inputSchema: { cursor: z.uuid(), limit },
    run: async ({ cursor, limit: pageLimit }) => {
      const c = cursors.get(cursor);
      if (!c || c.expires < Date.now())
        throw new NotFoundError("Cursor expired or belongs to another connection. Search again.");
      if (c.remaining.length)
        return pageItems(cursors, c.remaining, c.total, c.path, pageLimit, c.pageResults);
      // A cursor with no same-page remainder always carries Jiji's next-page path.
      return searchPage(
        cursors,
        await listings.fetchJSON<ListingSearchBody>(c.path ?? ""),
        pageLimit,
      );
    },
  });
