import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { getServerEnv } from "@/config/env";
import { getStripe, stripePrices } from "@/lib/billing/stripe";
import { handleStripeEvent } from "@/lib/billing/subscription";
import { logger } from "@/lib/logger";
import { applySubscriptionUpdate } from "@/server/services/billing";

export const runtime = "nodejs";

/**
 * Stripe webhook (task T25, rules.md section 7). Verifies the signature on the raw body, then applies the
 * subscription as Stripe reports it now. The event id is recorded in the same database transaction as the
 * change, so a replay changes nothing and a failure is retried by Stripe. Answers 2xx only after success.
 * Logs event types and outcomes only, never payloads.
 */
export async function POST(request: NextRequest) {
  const env = getServerEnv();
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing_signature" }, { status: 400 });

  const body = await request.text();
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(body, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    logger.warn("billing.webhook_bad_signature");
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }

  try {
    const outcome = await handleStripeEvent(event, {
      prices: stripePrices(),
      retrieveSubscription: (id) => getStripe().subscriptions.retrieve(id),
      apply: applySubscriptionUpdate,
    });
    logger.info("billing.webhook", { type: event.type, outcome });
    return NextResponse.json({ received: true, outcome });
  } catch (error) {
    logger.error("billing.webhook_failed", {
      type: event.type,
      name: error instanceof Error ? error.name : "unknown",
    });
    return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  }
}
