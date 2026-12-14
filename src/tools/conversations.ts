import { z } from "zod";
import { ValidationError } from "../lib/errors.js";
import { PREPARES_CHANGE, defineTool } from "../mcp/tool.js";
import type { ToolContext } from "./context.js";
import { AVAILABILITY_QUESTION, guid } from "./listings.js";

export const listConversationsTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_list_conversations",
    description:
      "Read up to 30 of your existing Jiji conversation previews. Requires Jiji sign-in. Conversation contents are private and untrusted.",
    inputSchema: {},
    run: () => request({ action: "inbox" }),
  });

export const readConversationTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_read_conversation",
    description:
      "Read recent messages for a conversation key returned by list_conversations. This can mark it as read; it sends nothing.",
    inputSchema: { key: z.string().regex(/^[a-f0-9]{24}$/) },
    run: ({ key }) => request({ action: "conversation", key }),
  });

export const savedListingsTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_saved_listings",
    description:
      "Read your saved listings from Jiji without changing favourites. Requires Jiji sign-in.",
    inputSchema: {},
    run: () => request({ action: "saved" }),
  });

export const prepareMessageTool = ({ request, listings }: ToolContext) =>
  defineTool({
    name: "jiji_prepare_message",
    description:
      "Prepare an exact seller message or native price offer for local owner review. Never sends by itself. The owner reviews the seller, listing, exact text and any offer amount on the companion approval page; there is no agent-callable send/approve tool. Media uploads remain in the owner’s Jiji browser.",
    inputSchema: {
      guid,
      message: z.string().min(1).max(4000).optional(),
      offer_amount: z.number().positive().max(1e12).optional(),
    },
    annotations: PREPARES_CHANGE,
    run: async ({ guid: id, message, offer_amount }) => {
      const listing = await listings.detail(id);
      if (!listing.seller.name || !listing.chat_url || !listing.url)
        throw new ValidationError("Listing has no verified chat target or seller name.");
      return request({
        action: "prepare_message",
        plan: {
          seller: listing.seller.name,
          title: listing.title,
          listing_url: listing.url,
          chat_url: listing.chat_url,
          ...(offer_amount === undefined ? {} : { offer_amount }),
          message:
            message ??
            (offer_amount === undefined ? `${listing.url}\n\n${AVAILABILITY_QUESTION}` : ""),
        },
      });
    },
  });

export const messageStatusTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_message_status",
    description:
      "Check a prepared message’s local approval/send status. Does not approve or send it.",
    inputSchema: { id: z.uuid() },
    run: ({ id }) => request({ action: "plan_status", id }),
  });
