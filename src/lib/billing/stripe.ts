import "server-only";
import Stripe from "stripe";
import { getServerEnv, requireEnv } from "@/config/env";
import type { PriceIds } from "./subscription";

let client: Stripe | null = null;

/** Lazy Stripe client (task T25). Calls time out and retry idempotent requests (rules.md section 7). */
export function getStripe(): Stripe {
  client ??= new Stripe(requireEnv("STRIPE_SECRET_KEY"), { timeout: 15_000, maxNetworkRetries: 2 });
  return client;
}

/** Checkout and the portal need the secret key and both prices; the webhook also needs its secret. */
export function isBillingConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_STARTER && env.STRIPE_PRICE_PRO);
}

/** Enough to call Stripe at all (account deletion cancels with the secret key alone). */
export function isStripeKeySet(): boolean {
  return Boolean(getServerEnv().STRIPE_SECRET_KEY);
}

export function stripePrices(): PriceIds {
  const env = getServerEnv();
  return { starter: env.STRIPE_PRICE_STARTER, pro: env.STRIPE_PRICE_PRO };
}
