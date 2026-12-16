// GENERATED from src/config/plans.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Plans, prices and limits (PRD section 9, decision D-062). Change them here only.
 * Limits are monthly (calendar month, UTC) unless noted. `null` means unlimited.
 *
 * Prices are shown in Indian rupees (GST included) to visitors in India and in US dollars to everyone else
 * (`currencyForCountry`). Stripe holds the real Price objects; each one is named by an environment
 * variable `STRIPE_PRICE_<PLAN>_<CURRENCY>_<INTERVAL>` (see `src/lib/billing/stripe.ts`).
 */

export type PlanId = "free" | "pro" | "max";
export type Currency = "inr" | "usd";
export type BillingInterval = "month" | "quarter";
export type UsageMetric =
  | "job_searches"
  | "tailored_applications"
  | "drafts_generated"
  | "outreach_sent"
  | "ats_checks"
  | "leads_unlocked";

export interface PlanPrice {
  /** Price per month on monthly billing. */
  month: number;
  /** Price for a 3-month pack, billed every 3 months. */
  quarter: number;
}

export interface PlanConfig {
  id: PlanId;
  name: string;
  prices: Record<Currency, PlanPrice>;
  summary: string;
  limits: Record<UsageMetric, number | null>;
  /** Most emails a day; the user can choose a lower cap in settings. */
  maxDailySendCap: number;
}

export const PLANS: Record<PlanId, PlanConfig> = {
  free: {
    id: "free",
    name: "Free",
    prices: { inr: { month: 0, quarter: 0 }, usd: { month: 0, quarter: 0 } },
    summary:
      "Try everything: tailored applications, ATS checks, outreach drafts and a few real emails from your Gmail.",
    limits: {
      job_searches: 12,
      tailored_applications: 6,
      drafts_generated: 8,
      outreach_sent: 10,
      ats_checks: 3,
      leads_unlocked: 8,
    },
    maxDailySendCap: 2,
  },
  pro: {
    id: "pro",
    name: "Pro",
    prices: { inr: { month: 399, quarter: 999 }, usd: { month: 9, quarter: 24 } },
    summary: "For an active job search: enough tailored applications and outreach for most months.",
    limits: {
      job_searches: 60,
      tailored_applications: 40,
      drafts_generated: 60,
      outreach_sent: 150,
      ats_checks: 40,
      leads_unlocked: 30,
    },
    maxDailySendCap: 10,
  },
  max: {
    id: "max",
    name: "Max",
    prices: { inr: { month: 799, quarter: 1999 }, usd: { month: 24, quarter: 59 } },
    summary: "For a full-time search: the highest limits and daily sending cap.",
    limits: {
      job_searches: 200,
      tailored_applications: 150,
      drafts_generated: 300,
      outreach_sent: 600,
      ats_checks: 150,
      leads_unlocked: 150,
    },
    maxDailySendCap: 25,
  },
};

export const PLAN_ORDER: PlanId[] = ["free", "pro", "max"];
export const CURRENCIES: Currency[] = ["inr", "usd"];
export const INTERVALS: BillingInterval[] = ["month", "quarter"];

/**
 * True once the founder has confirmed prices and limits (D-062, 2026-12-16). While false, the pricing and
 * billing pages say they are not final.
 */
export const PRICES_FINAL = true;

export function getPlan(id: string | null | undefined): PlanConfig {
  if (id && id in PLANS) return PLANS[id as PlanId];
  return PLANS.free;
}

/** Rupees for visitors in India, dollars for everyone else and when the country is unknown. */
export function currencyForCountry(country: string | null | undefined): Currency {
  return country?.trim().toUpperCase() === "IN" ? "inr" : "usd";
}

export function parseCurrency(value: unknown): Currency | null {
  return value === "inr" || value === "usd" ? value : null;
}

/** "₹399" or "$9"; whole amounts, grouped the Indian way for rupees ("₹1,999"). */
export function formatPrice(amount: number, currency: Currency): string {
  return currency === "inr" ? `₹${amount.toLocaleString("en-IN")}` : `$${amount.toLocaleString("en-US")}`;
}
