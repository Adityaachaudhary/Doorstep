import "server-only";
import Stripe from "stripe";
import { getServerEnv, requireEnv } from "@/config/env";
import { CURRENCIES, INTERVALS } from "@/config/plans";
import { PAID_PLANS, priceEnvName, type PriceIds } from "./subscription";

let client: Stripe | null = null;

/** Lazy Stripe client (task T25). Calls time out and retry idempotent requests (rules.md section 7). */
export function getStripe(): Stripe {
  client ??= new Stripe(requireEnv("STRIPE_SECRET_KEY"), { timeout: 15_000, maxNetworkRetries: 2 });
  return client;
}

/** Every Price id that is set, keyed "pro_inr_month" and so on (D-062). */
export function stripePrices(): PriceIds {
  const env = getServerEnv() as unknown as Record<string, string | undefined>;
  const prices: PriceIds = {};
  for (const plan of PAID_PLANS)
    for (const currency of CURRENCIES)
      for (const interval of INTERVALS) {
        const id = env[priceEnvName(plan, currency, interval)];
        if (id) prices[`${plan}_${currency}_${interval}`] = id;
      }
  return prices;
}

/**
 * Checkout and the portal need the secret key and, for at least one currency, the monthly Price of every
 * paid plan. Other combinations (the other currency, 3-month packs) are offered only when they are set.
 */
export function isBillingConfigured(): boolean {
  if (!getServerEnv().STRIPE_SECRET_KEY) return false;
  const prices = stripePrices();
  return CURRENCIES.some((c) => PAID_PLANS.every((p) => Boolean(prices[`${p}_${c}_month`])));
}

/** Enough to call Stripe at all (account deletion cancels with the secret key alone). */
export function isStripeKeySet(): boolean {
  return Boolean(getServerEnv().STRIPE_SECRET_KEY);
}
