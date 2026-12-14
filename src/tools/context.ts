import type { CursorStore } from "../domain/pagination.js";
import type { CompanionRequest } from "../services/companion.js";
import type { ListingClient } from "../services/listings.js";

/** Dependencies shared by every Jiji tool. */
export interface ToolContext {
  request: CompanionRequest;
  listings: ListingClient;
  cursors: CursorStore;
}
