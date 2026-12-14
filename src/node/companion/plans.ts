import { randomUUID } from "node:crypto";
import { errorMessage, NotFoundError, ValidationError } from "../../lib/errors.js";

export type PlanType = "jiji_message" | "jiji_api_action" | "jiji_advert";
export type PlanState = "pending" | "executing" | "sent" | "submitted" | "uncertain" | "expired";

/** What an agent prepared; only the local owner can approve it. */
export interface PlanInput {
  type: PlanType;
  seller?: unknown;
  title?: unknown;
  listing_url?: string;
  chat_url?: string;
  message?: string;
  offer_amount?: number;
  operation?: string;
  parameters?: unknown;
  purpose?: string;
}

export interface Plan extends PlanInput {
  id: string;
  state: PlanState;
  created: number;
  expires: number;
  result?: unknown;
}

export type PublicPlan = ReturnType<ApprovalPlans["public"]>;

const PLAN_TTL_MS = 10 * 60000;
const MAX_PLANS = 100;

/**
 * In-memory approval plans with exactly-once execution: a plan leaves
 * `pending` before its first await, and failures become `uncertain` (never
 * retried automatically).
 */
export class ApprovalPlans {
  private readonly plans = new Map<string, Plan>();

  prepare(value: PlanInput): PublicPlan {
    for (const [id, p] of this.plans)
      if (p.expires < Date.now() && p.state !== "executing") this.plans.delete(id);
    if (this.plans.size >= MAX_PLANS) throw new ValidationError("Too many pending plans.");
    const plan: Plan = {
      ...value,
      id: randomUUID(),
      state: "pending",
      created: Date.now(),
      expires: Date.now() + PLAN_TTL_MS,
    };
    this.plans.set(plan.id, plan);
    return this.public(plan);
  }

  public(p: Plan) {
    return {
      id: p.id,
      type: p.type,
      seller: p.seller,
      title: p.title,
      listing_url: p.listing_url,
      message: p.message,
      offer_amount: p.offer_amount,
      state: p.state,
      expires_at: new Date(p.expires).toISOString(),
      result: p.result,
      operation: p.operation,
      parameters: p.parameters,
      purpose: p.purpose,
    };
  }

  get(id: string): Plan {
    const p = this.plans.get(id);
    if (!p) throw new NotFoundError("Plan not found.");
    return p;
  }

  async approve(id: string, send: (plan: Plan) => Promise<unknown>): Promise<PublicPlan> {
    const p = this.get(id);
    if (p.state !== "pending")
      throw new ValidationError("This plan was already handled. It cannot be sent again.");
    if (p.expires < Date.now()) {
      p.state = "expired";
      throw new ValidationError("Plan expired. Prepare a new one.");
    }
    p.state = "executing";
    try {
      p.result = await send(p);
      p.state = p.type === "jiji_message" ? "sent" : "submitted";
      return this.public(p);
    } catch (e) {
      p.state = "uncertain";
      p.result = {
        error: errorMessage(e),
        message: "No automatic retry. Check the result on Jiji before preparing another action.",
      };
      return this.public(p);
    }
  }
}
