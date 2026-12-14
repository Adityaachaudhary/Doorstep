// GENERATED from src/config/plans.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Plans and limits. PRICES AND LIMITS ARE PLACEHOLDERS (PRD section 9). Change them here only.
 * Limits are monthly unless noted. `null` means unlimited.
 */

export type PlanId = "free" | "starter" | "pro";
export type UsageMetric =
  "job_searches" | "tailored_applications" | "drafts_generated" | "outreach_sent" | "ats_checks";

export interface PlanConfig {
  id: PlanId;
  name: string;
  /** null while pricing is undecided */
  priceUsdMonthly: number | null;
  summary: string;
  limits: Record<UsageMetric, number | null>;
  maxDailySendCap: number;
}

export const PLANS: Record<PlanId, PlanConfig> = {
  free: {
    id: "free",
    name: "Free",
    priceUsdMonthly: 0,
    summary: "Profile, resume and LinkedIn import, ATS check, a few job refreshes and drafts. No sending.",
    limits: {
      job_searches: 4,
      tailored_applications: 3,
      drafts_generated: 3,
      outreach_sent: 0,
      ats_checks: 3,
    },
    maxDailySendCap: 0,
  },
  starter: {
    id: "starter",
    name: "Starter",
    priceUsdMonthly: null,
    summary: "More refreshes and tailored applications, outreach sending with a low daily cap.",
    limits: {
      job_searches: 30,
      tailored_applications: 20,
      drafts_generated: 30,
      outreach_sent: 60,
      ats_checks: 20,
    },
    maxDailySendCap: 10,
  },
  pro: {
    id: "pro",
    name: "Pro",
    priceUsdMonthly: null,
    summary: "Highest limits and daily sending cap.",
    limits: {
      job_searches: 120,
      tailored_applications: 100,
      drafts_generated: 150,
      outreach_sent: 300,
      ats_checks: 100,
    },
    maxDailySendCap: 25,
  },
};

export const PLAN_ORDER: PlanId[] = ["free", "starter", "pro"];

/**
 * False while prices and limits are placeholders (PRD section 9). The pricing and billing pages then say so,
 * and a paid plan without a price shows "Price to be announced". Set to true once the founder confirms them.
 */
export const PRICES_FINAL = false;

export function getPlan(id: string | null | undefined): PlanConfig {
  if (id && id in PLANS) return PLANS[id as PlanId];
  return PLANS.free;
}
