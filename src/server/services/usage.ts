import "server-only";
import { getPlan, type PlanConfig, type UsageMetric } from "@/config/plans";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/** Plan limits and monthly counters (docs/DATABASE.md section 7). Counting happens in the database. */

export interface UsageSummary {
  plan: PlanConfig;
  used: number;
  limit: number | null;
  remaining: number | null;
}

export function currentPeriodStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
}

export async function userPlan(userId: string): Promise<PlanConfig> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("plan").eq("id", userId).maybeSingle();
  if (error) logger.error("usage.plan_failed", { code: error.code });
  return getPlan((data as { plan?: string } | null)?.plan);
}

export async function getUsage(userId: string, metric: UsageMetric): Promise<UsageSummary> {
  const supabase = await createClient();
  const [plan, counter] = await Promise.all([
    userPlan(userId),
    supabase
      .from("usage_counters")
      .select("count")
      .eq("user_id", userId)
      .eq("metric", metric)
      .eq("period_start", currentPeriodStart())
      .maybeSingle(),
  ]);
  const used = (counter.data as { count?: number } | null)?.count ?? 0;
  const limit = plan.limits[metric];
  return { plan, used, limit, remaining: limit === null ? null : Math.max(0, limit - used) };
}

/**
 * Counts one use of `metric` if the user's plan allows it this month, in one database statement, so two
 * parallel requests cannot both take the last slot. Throws PLAN_LIMIT when the limit is reached.
 */
export async function consumeUsage(
  userId: string,
  metric: UsageMetric,
  limitMessage: (plan: PlanConfig) => string,
) {
  const plan = await userPlan(userId);
  const { data, error } = await createAdminClient().rpc("consume_usage", {
    p_user_id: userId,
    p_metric: metric,
    p_limit: plan.limits[metric],
  });
  if (error) {
    logger.error("usage.consume_failed", { metric, code: error.code });
    throw new AppError("INTERNAL", "Your usage could not be checked. Try again in a moment.");
  }
  if (data !== true) throw new AppError("PLAN_LIMIT", limitMessage(plan));
}

/**
 * Gives back one use of `metric` counted this month, when the work it paid for could not start. Best
 * effort: a failure is logged, never shown, because the user's request already failed for another reason.
 */
export async function refundUsage(userId: string, metric: UsageMetric): Promise<void> {
  const { error } = await createAdminClient().rpc("refund_usage", {
    p_user_id: userId,
    p_metric: metric,
    p_period_start: currentPeriodStart(),
  });
  if (error) logger.error("usage.refund_failed", { metric, code: error.code });
}
