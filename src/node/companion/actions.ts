import { buildAction, buildRead, isWorkflowName } from "../../domain/catalog.js";
import { validatePath } from "../../domain/protocol.js";
import { CompanionError, ValidationError } from "../../lib/errors.js";
import { asRecord, toText } from "../../lib/json.js";
import type { AdvertParameters, MessagePlan } from "../../services/companion.js";
import type { JijiBrowser } from "../browser/driver.js";
import type { ApprovalPlans, PublicPlan } from "./plans.js";

export interface CompanionState {
  enabled: boolean;
  cloudConnected: boolean;
}

export interface ActionDeps {
  browser: JijiBrowser;
  plans: ApprovalPlans;
  state: CompanionState;
  /** Local control-page origin, used for approval links. */
  origin: string;
}

const isValidOffer = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 1e12;

function isCompleteMessagePlan(plan: unknown): plan is MessagePlan {
  const p = asRecord(plan);
  return Boolean(
    plan &&
    p.seller &&
    p.listing_url &&
    typeof p.message === "string" &&
    p.message.length <= 4000 &&
    p.chat_url &&
    (p.offer_amount === undefined || isValidOffer(p.offer_amount)),
  );
}

/**
 * Executes one companion message from either transport (local socket or
 * cloud relay). Messages are untrusted JSON: every field is re-validated
 * here. Preparing only creates a pending plan; nothing here approves one.
 */
export function createActionHandler({ browser, plans, state, origin }: ActionDeps) {
  const publicPlan = (p: PublicPlan) => ({ ...p, approval_url: `${origin}/approve/${p.id}` });

  return async function action(message: unknown): Promise<unknown> {
    const m = asRecord(message);
    if (m.action === "status")
      return {
        ...(await browser.run(() => browser.status())),
        connected: state.enabled,
        companion_url: origin,
        cloud_connected: state.cloudConnected,
        cloud_transport: "hibernating-websocket",
      };
    if (m.action === "login") return browser.run(() => browser.login());
    if (!state.enabled)
      throw new CompanionError(
        "Jiji companion is disconnected. Reconnect on its local control page.",
      );
    switch (m.action) {
      case "fetch": {
        const path = validatePath(String(m.path));
        return browser.run(() => browser.fetch(path));
      }
      case "inbox":
        return browser.run(() => browser.inbox());
      case "conversation":
        return browser.run(() => browser.conversation(String(m.key)));
      case "saved":
        return browser.run(() => browser.saved());
      case "resource": {
        const resource = String(m.resource);
        buildRead(resource, m.parameters);
        return browser.run(() => browser.readResource(resource, m.parameters));
      }
      case "workflow":
      case "inspect_workflow": {
        const workflow = m.workflow;
        if (!isWorkflowName(workflow)) throw new ValidationError("Unknown workflow.");
        return browser.run(() => browser.workflow(workflow, m.action === "inspect_workflow"));
      }
      case "prepare_action": {
        const p = buildAction(String(m.operation), m.parameters);
        return publicPlan(
          plans.prepare({
            type: "jiji_api_action",
            operation: p.operation,
            parameters: p.parameters,
            title: p.title,
            purpose: toText(m.purpose || "").slice(0, 500),
          }),
        );
      }
      case "prepare_advert": {
        const parameters = m.parameters as AdvertParameters;
        const p = await browser.run(() => browser.prepareAdvert(parameters));
        return publicPlan(
          plans.prepare({
            type: "jiji_advert",
            operation: p.operation,
            parameters: p.parameters,
            title: p.title,
            purpose: p.notice,
          }),
        );
      }
      case "prepare_message": {
        if (!isCompleteMessagePlan(m.plan))
          throw new ValidationError("Message plan is incomplete.");
        return publicPlan(plans.prepare({ ...m.plan, type: "jiji_message" }));
      }
      case "plan_status":
        return publicPlan(plans.public(plans.get(String(m.id))));
      default:
        throw new ValidationError("Unsupported companion action.");
    }
  };
}
