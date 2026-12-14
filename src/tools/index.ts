import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTool } from "../mcp/tool.js";
import {
  accountDataTool,
  actionStatusTool,
  capabilitiesTool,
  inspectWorkflowTool,
  openWorkflowTool,
  prepareActionTool,
  prepareAdvertTool,
} from "./account.js";
import { connectionStatusTool, openSignInTool } from "./connection.js";
import type { ToolContext } from "./context.js";
import {
  listConversationsTool,
  messageStatusTool,
  prepareMessageTool,
  readConversationTool,
  savedListingsTool,
} from "./conversations.js";
import {
  compareListingsTool,
  listingDetailsTool,
  marketPricesTool,
  sellerContactTool,
  whatsappHandoffTool,
} from "./listings.js";
import { nextPageTool, searchTool } from "./search.js";

/**
 * Registers every Jiji tool. Registration order is the `tools/list` order and
 * is part of the public contract (see tests/contract).
 */
export function registerJijiTools(server: McpServer, ctx: ToolContext): void {
  registerTool(server, connectionStatusTool(ctx));
  registerTool(server, openSignInTool(ctx));
  registerTool(server, searchTool(ctx));
  registerTool(server, nextPageTool(ctx));
  registerTool(server, listingDetailsTool(ctx));
  registerTool(server, compareListingsTool(ctx));
  registerTool(server, marketPricesTool(ctx));
  registerTool(server, sellerContactTool(ctx));
  registerTool(server, whatsappHandoffTool(ctx));
  registerTool(server, listConversationsTool(ctx));
  registerTool(server, readConversationTool(ctx));
  registerTool(server, savedListingsTool(ctx));
  registerTool(server, prepareMessageTool(ctx));
  registerTool(server, messageStatusTool(ctx));
  registerTool(server, capabilitiesTool());
  registerTool(server, accountDataTool(ctx));
  registerTool(server, prepareActionTool(ctx));
  registerTool(server, prepareAdvertTool(ctx));
  registerTool(server, openWorkflowTool(ctx));
  registerTool(server, inspectWorkflowTool(ctx));
  registerTool(server, actionStatusTool(ctx));
}
