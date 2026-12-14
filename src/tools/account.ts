import { z } from "zod";
import {
  accountResourceNames,
  actionNames,
  buildAction,
  buildRead,
  featureMap,
  validateUserData,
  workflowNames,
} from "../domain/catalog.js";
import { UpstreamError } from "../lib/errors.js";
import { asRecord, toText } from "../lib/json.js";
import { PREPARES_CHANGE, defineTool } from "../mcp/tool.js";
import type { ToolContext } from "./context.js";

const record = z.record(z.string(), z.unknown());

export const capabilitiesTool = () =>
  defineTool({
    name: "jiji_capabilities",
    description:
      "Inspect the full mapped feature catalog, supported read resources, owner-approved action schemas, and owner handoffs. A mapped feature is not a claim that every write was live-tested.",
    inputSchema: {
      section: z.enum(["overview", "reads", "actions", "workflows"]).default("overview"),
      name: z.string().max(80).optional(),
    },
    run: ({ section, name }) => {
      const map = featureMap();
      const group: { name: string; title: string; mode?: string }[] | null =
        section === "reads"
          ? map.read_resources
          : section === "actions"
            ? map.owner_approved_actions
            : section === "workflows"
              ? map.workflows
              : null;
      if (group)
        return name
          ? group.find((x) => x.name === name) || { error: "Unknown catalog name" }
          : group.map(({ name: n, title, mode }) => ({ name: n, title, mode }));
      return {
        read_resources: map.read_resources.length,
        owner_approved_actions: map.owner_approved_actions.length,
        workflows: map.workflows.length,
        verification: map.verification,
        sources: map.sources,
        instructions:
          "List a section, then request its name to see the exact parameter schema. Payments, credentials and identity uploads use owner handoff.",
      };
    },
  });

export const accountDataTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_account_data",
    description:
      "Read a mapped Jiji resource: your adverts/forms, favourites/searches, profile/business/store/delivery settings, notifications, follows, feedback, chats/media, orders/tracking, inspections, balance/history or promotion information. Use capabilities to discover each exact parameter schema. Never requests passwords, session credentials or bulk seller contacts.",
    inputSchema: {
      resource: z.enum(accountResourceNames),
      parameters: record.default({}),
    },
    run: async ({ resource, parameters }) => {
      // Validate locally first so malformed parameters never reach the browser.
      buildRead(resource, parameters);
      const result = asRecord(await request({ action: "resource", resource, parameters }));
      if (result.error) throw new UpstreamError(toText(result.error));
      if (result.status !== 200)
        throw new UpstreamError(
          `Jiji returned HTTP ${String(result.status)}. Complete login or resolve access restrictions in Jiji; no retry was attempted.`,
        );
      return result.body;
    },
  });

export const prepareActionTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_prepare_action",
    description:
      "Prepare a mapped account/marketplace change for exact local owner review. Examples: save/follow, notifications, business details, advert close/delete/publish, feedback/report/callback and chat status. Preparing sends no mutation. No MCP tool can approve it. Discover exact parameter schemas with capabilities. Payments, passwords, identity and permanent account deletion are owner handoffs.",
    inputSchema: {
      operation: z.enum(actionNames),
      parameters: record,
      purpose: z.string().min(5).max(500),
    },
    annotations: PREPARES_CHANGE,
    run: ({ operation, parameters, purpose }) => {
      buildAction(operation, parameters);
      return request({ action: "prepare_action", operation, parameters, purpose });
    },
  });

export const prepareAdvertTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_prepare_advert",
    description:
      "Prepare a new or edited advert for local owner review using Jiji’s current category form. Upload photos directly on Jiji through the owner workflow first. Does not publish or upload files. Paid packages cannot be selected by this tool.",
    inputSchema: {
      advert_id: z.number().int().positive().optional(),
      category_id: z.number().int().positive(),
      region_id: z.number().int().positive(),
      fields: record,
    },
    annotations: PREPARES_CHANGE,
    run: (args) => {
      validateUserData(args.fields);
      return request({ action: "prepare_advert", parameters: args });
    },
  });

export const openWorkflowTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_open_workflow",
    description:
      "Open a mapped Jiji workflow in the extension-free browser for owner interaction. Covers media/uploads, adverts, feedback, Saved Search setup, notifications, business settings, Safe Deal checkout/disputes, Premium/Pro Sales/balance, CVs, inspections, identity, credentials and account deletion. Opening a page does not complete the action; the owner must perform sensitive final steps.",
    inputSchema: { workflow: z.enum(workflowNames) },
    annotations: { ...PREPARES_CHANGE, idempotentHint: true },
    run: ({ workflow }) => request({ action: "workflow", workflow }),
  });

export const inspectWorkflowTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_inspect_workflow",
    description:
      "Read the visible page and non-secret form controls for a mapped Jiji workflow. Does not submit forms, upload files, change credentials or authorize payments. Password/OTP/token controls are excluded.",
    inputSchema: { workflow: z.enum(workflowNames) },
    run: ({ workflow }) => request({ action: "inspect_workflow", workflow }),
  });

export const actionStatusTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_action_status",
    description:
      "Check a prepared action’s approval/execution result. Does not approve or execute it.",
    inputSchema: { id: z.uuid() },
    run: ({ id }) => request({ action: "plan_status", id }),
  });
