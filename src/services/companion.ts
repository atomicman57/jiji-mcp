/**
 * Messages the MCP tools send to the owner's browser companion. The same
 * protocol is carried over a local Unix socket (stdio server) and over the
 * Durable Object's hibernating WebSocket (cloud relay).
 */
export interface MessagePlan {
  seller: unknown;
  title: unknown;
  listing_url: string;
  chat_url: string;
  offer_amount?: number;
  message: string;
}

export interface AdvertParameters {
  advert_id?: number | undefined;
  category_id: number;
  region_id: number;
  fields: Record<string, unknown>;
  editing?: boolean;
}

export type CompanionMessage =
  | { action: "status" }
  | { action: "login" }
  | { action: "fetch"; path: string }
  | { action: "inbox" }
  | { action: "conversation"; key: string }
  | { action: "saved" }
  | { action: "resource"; resource: string; parameters: Record<string, unknown> }
  | { action: "workflow"; workflow: string }
  | { action: "inspect_workflow"; workflow: string }
  | {
      action: "prepare_action";
      operation: string;
      parameters: Record<string, unknown>;
      purpose: string;
    }
  | { action: "prepare_advert"; parameters: AdvertParameters }
  | { action: "prepare_message"; plan: MessagePlan }
  | { action: "plan_status"; id: string };

export type CompanionAction = CompanionMessage["action"];

/** Every action the companion understands, in protocol order. */
export const companionActions: readonly CompanionAction[] = [
  "status",
  "login",
  "fetch",
  "inbox",
  "conversation",
  "saved",
  "resource",
  "workflow",
  "inspect_workflow",
  "prepare_action",
  "prepare_advert",
  "prepare_message",
  "plan_status",
];

/** Actions that read or change the owner's account beyond listings/chats. */
export const accountFeatureActions: readonly CompanionAction[] = [
  "resource",
  "workflow",
  "inspect_workflow",
  "prepare_action",
  "prepare_advert",
];

/** A companion fetch: HTTP status plus a sanitised JSON body, or an error. */
export interface FetchResult<B = unknown> {
  status?: number;
  body?: B;
  error?: string;
}

/**
 * Transport-agnostic request function. Results are untyped JSON because the
 * companion runs on the owner's computer and may be a different version.
 */
export type CompanionRequest = (message: CompanionMessage) => Promise<unknown>;
