import type Stripe from "stripe";
import type { PlanId } from "@/config/plans";

/**
 * Stripe billing rules (task T25, PRD 7.8, rules.md section 7). Pure: no env, no network, no database.
 * The webhook route passes the Stripe client and the database write in; tests pass fakes.
 */

/** Values of the subscription_status enum (migration 0001). */
export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled" | "incomplete";

export type PaidPlanId = Exclude<PlanId, "free">;
export const PAID_PLANS: readonly PaidPlanId[] = ["starter", "pro"];

export interface PriceIds {
  starter?: string;
  pro?: string;
}

export function priceForPlan(plan: PaidPlanId, prices: PriceIds): string | null {
  return prices[plan] ?? null;
}

/** The plan a Stripe price belongs to. An unknown price gives no paid plan. */
export function planForPrice(priceId: string | null | undefined, prices: PriceIds): PlanId {
  if (!priceId) return "free";
  for (const plan of PAID_PLANS) if (prices[plan] === priceId) return plan;
  return "free";
}

/** Stripe's statuses mapped onto ours. Unpaid and paused restrict the account like past_due. */
export function mapStripeStatus(status: string): SubscriptionStatus {
  switch (status) {
    case "active":
    case "trialing":
    case "past_due":
    case "canceled":
    case "incomplete":
      return status;
    case "unpaid":
    case "paused":
      return "past_due";
    case "incomplete_expired":
      return "canceled";
    default:
      return "incomplete";
  }
}

/** The plan whose limits apply: the paid plan only while the subscription is active or trialing. */
export function effectivePlan(plan: PlanId, status: SubscriptionStatus | null): PlanId {
  return status === "active" || status === "trialing" ? plan : "free";
}

/** Restricted: a paid subscription whose payment failed. Limits drop to Free; no data is deleted. */
export const isRestricted = (status: SubscriptionStatus | null) => status === "past_due";

export interface SubscriptionUpdate {
  eventId: string;
  eventType: string;
  customerId: string;
  subscriptionId: string;
  plan: PlanId;
  status: SubscriptionStatus;
  periodEnd: string | null;
}

const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : (value?.id ?? null);

/** Reads what the database needs from a subscription as Stripe reports it now. */
export function subscriptionUpdate(
  event: { id: string; type: string },
  sub: Stripe.Subscription,
  prices: PriceIds,
): SubscriptionUpdate | null {
  const customerId = idOf(sub.customer);
  if (!customerId) return null;
  const item = sub.items?.data?.[0];
  const periodEnd = item?.current_period_end;
  return {
    eventId: event.id,
    eventType: event.type,
    customerId,
    subscriptionId: sub.id,
    plan: planForPrice(item?.price?.id, prices),
    status: mapStripeStatus(sub.status),
    periodEnd: typeof periodEnd === "number" ? new Date(periodEnd * 1000).toISOString() : null,
  };
}

/** The subscription an event is about, or null for events billing does not use. */
export function subscriptionIdOf(event: Stripe.Event): string | null {
  const object = event.data.object as unknown as Record<string, unknown>;
  switch (event.type) {
    case "checkout.session.completed":
      return (object.mode === "subscription" && idOf(object.subscription as string | { id: string })) || null;
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
      return typeof object.id === "string" ? object.id : null;
    case "invoice.paid":
    case "invoice.payment_failed": {
      // API 2025 and later: the subscription sits under parent.subscription_details.
      const parent = object.parent as {
        subscription_details?: { subscription?: string | { id: string } };
      } | null;
      return (
        idOf(parent?.subscription_details?.subscription) ??
        idOf(object.subscription as string | { id: string } | undefined) ??
        null
      );
    }
    default:
      return null;
  }
}

export type WebhookOutcome = "ignored" | "duplicate" | "unknown_customer" | "stale" | "applied";

export interface WebhookDeps {
  prices: PriceIds;
  retrieveSubscription(id: string): Promise<Stripe.Subscription>;
  apply(update: SubscriptionUpdate): Promise<Exclude<WebhookOutcome, "ignored">>;
}

/**
 * Handles one verified event. The subscription is fetched again from Stripe, so a replayed or late event
 * applies the current state, and the database ignores an event id it has already applied. Throws when
 * Stripe or the database fails, so the route answers 500 and Stripe retries.
 */
export async function handleStripeEvent(event: Stripe.Event, deps: WebhookDeps): Promise<WebhookOutcome> {
  const subscriptionId = subscriptionIdOf(event);
  if (!subscriptionId) return "ignored";
  const sub = await deps.retrieveSubscription(subscriptionId);
  const update = subscriptionUpdate(event, sub, deps.prices);
  if (!update) return "ignored";
  return deps.apply(update);
}
