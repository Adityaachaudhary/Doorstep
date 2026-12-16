import "server-only";
import { getPublicEnv } from "@/config/env";
import {
  type BillingInterval,
  type Currency,
  getPlan,
  type PlanConfig,
  type UsageMetric,
} from "@/config/plans";
import { getStripe, isBillingConfigured, stripePrices } from "@/lib/billing/stripe";
import {
  isRestricted,
  offeredIntervals,
  PAID_PLANS,
  priceForPlan,
  type PaidPlanId,
  type SubscriptionStatus,
  type SubscriptionUpdate,
  type WebhookOutcome,
} from "@/lib/billing/subscription";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getUsage, type UsageSummary } from "./usage";

/** Billing (task T25, Architecture 5.9). Stripe holds prices and payment; plans.ts holds the limits. */

const METRICS: UsageMetric[] = [
  "job_searches",
  "tailored_applications",
  "drafts_generated",
  "outreach_sent",
  "ats_checks",
  "leads_unlocked",
];

export interface BillingOverview {
  plan: PlanConfig;
  subscription: {
    plan: PlanConfig;
    status: SubscriptionStatus;
    periodEnd: string | null;
    hasCustomer: boolean;
  } | null;
  restricted: boolean;
  usage: Array<{ metric: UsageMetric; summary: UsageSummary }>;
  configured: boolean;
  /** Billing periods with a Stripe Price set, per paid plan and currency. */
  offered: Record<PaidPlanId, Record<Currency, BillingInterval[]>>;
}

export async function getBillingOverview(userId: string): Promise<BillingOverview> {
  const supabase = await createClient();
  const [profile, sub, usage] = await Promise.all([
    supabase.from("profiles").select("plan").eq("id", userId).maybeSingle(),
    supabase
      .from("subscriptions")
      .select("plan,status,current_period_end,stripe_customer_id")
      .eq("user_id", userId)
      .maybeSingle(),
    Promise.all(METRICS.map(async (metric) => ({ metric, summary: await getUsage(userId, metric) }))),
  ]);
  const row = sub.data as {
    plan: string;
    status: SubscriptionStatus;
    current_period_end: string | null;
    stripe_customer_id: string | null;
  } | null;
  return {
    plan: getPlan((profile.data as { plan?: string } | null)?.plan),
    subscription: row
      ? {
          plan: getPlan(row.plan),
          status: row.status,
          periodEnd: row.current_period_end,
          hasCustomer: Boolean(row.stripe_customer_id),
        }
      : null,
    restricted: isRestricted(row?.status ?? null),
    usage,
    configured: isBillingConfigured(),
    offered: offeredPrices(),
  };
}

function offeredPrices(): BillingOverview["offered"] {
  const prices = stripePrices();
  const out = {} as BillingOverview["offered"];
  for (const plan of PAID_PLANS) {
    out[plan] = { inr: offeredIntervals(plan, "inr", prices), usd: offeredIntervals(plan, "usd", prices) };
  }
  return out;
}

function requireBilling() {
  if (!isBillingConfigured()) {
    throw new AppError("FEATURE_DISABLED", "Payments are not set up yet. Try again later.");
  }
}

async function storedCustomer(
  userId: string,
): Promise<{ customerId: string; status: SubscriptionStatus } | null> {
  const { data, error } = await createAdminClient()
    .from("subscriptions")
    .select("stripe_customer_id,status,stripe_subscription_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("billing.customer_read_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your billing details could not be loaded. Try again in a moment.");
  }
  const row = data as { stripe_customer_id: string; status: SubscriptionStatus } | null;
  return row ? { customerId: row.stripe_customer_id, status: row.status } : null;
}

async function customerFor(user: { id: string; email: string | null }): Promise<string> {
  const existing = await storedCustomer(user.id);
  if (existing) return existing.customerId;
  const customer = await getStripe().customers.create(
    { email: user.email ?? undefined, metadata: { user_id: user.id } },
    // Two quick clicks make one customer, not two.
    { idempotencyKey: `customer-${user.id}` },
  );
  const { data, error } = await createAdminClient().rpc("ensure_stripe_customer", {
    p_user_id: user.id,
    p_customer_id: customer.id,
  });
  if (error || typeof data !== "string") {
    logger.error("billing.customer_save_failed", { code: error?.code });
    throw new AppError("INTERNAL", "Your billing details could not be saved. Try again in a moment.");
  }
  return data;
}

const appUrl = () => getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");

/**
 * A Stripe Checkout page for a paid plan. A user who already pays (or whose payment failed) is sent to the
 * Customer Portal instead, so a second subscription is never started.
 */
export async function startCheckout(
  user: { id: string; email: string | null },
  plan: PaidPlanId,
  currency: Currency,
  interval: BillingInterval,
): Promise<string> {
  requireBilling();
  const existing = await storedCustomer(user.id);
  if (
    existing &&
    (existing.status === "active" || existing.status === "trialing" || existing.status === "past_due")
  ) {
    return openPortal(user.id);
  }
  const price = priceForPlan(plan, currency, interval, stripePrices());
  if (!price) throw new AppError("FEATURE_DISABLED", "This plan is not available yet.");
  const customer = await customerFor(user);
  try {
    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      customer,
      line_items: [{ price, quantity: 1 }],
      client_reference_id: user.id,
      subscription_data: { metadata: { user_id: user.id } },
      success_url: `${appUrl()}/billing?checkout=success`,
      cancel_url: `${appUrl()}/billing?checkout=cancelled`,
    });
    if (!session.url) throw new Error("no_url");
    return session.url;
  } catch (error) {
    logger.error("billing.checkout_failed", { name: error instanceof Error ? error.name : "unknown" });
    throw new AppError("PROVIDER_FAILED", "Stripe could not open the checkout page. Try again in a moment.");
  }
}

/** The Stripe Customer Portal: payment method, invoices, plan change and cancellation. */
export async function openPortal(userId: string): Promise<string> {
  requireBilling();
  const existing = await storedCustomer(userId);
  if (!existing) throw new AppError("NOT_FOUND", "You do not have billing details yet. Choose a plan first.");
  try {
    const session = await getStripe().billingPortal.sessions.create({
      customer: existing.customerId,
      return_url: `${appUrl()}/billing`,
    });
    return session.url;
  } catch (error) {
    logger.error("billing.portal_failed", { name: error instanceof Error ? error.name : "unknown" });
    throw new AppError("PROVIDER_FAILED", "Stripe could not open the billing portal. Try again in a moment.");
  }
}

/** Webhook write: event id, subscription and the plan the app uses, in one database transaction. */
export async function applySubscriptionUpdate(
  update: SubscriptionUpdate,
): Promise<Exclude<WebhookOutcome, "ignored">> {
  const { data, error } = await createAdminClient().rpc("apply_stripe_subscription", {
    p_event_id: update.eventId,
    p_event_type: update.eventType,
    p_customer_id: update.customerId,
    p_subscription_id: update.subscriptionId,
    p_plan: update.plan,
    p_status: update.status,
    p_period_end: update.periodEnd,
  });
  if (error) {
    logger.error("billing.apply_failed", { code: error.code });
    throw new AppError("INTERNAL", "apply_failed");
  }
  return data as Exclude<WebhookOutcome, "ignored">;
}
