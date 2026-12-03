import { getPlan, type UsageMetric } from "@/config/plans";

export interface LimitCheck {
  allowed: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
}

/** Pure limit check. The server action reads usage_counters and calls this (docs/DATABASE.md section 7). */
export function checkLimit(planId: string | null | undefined, metric: UsageMetric, used: number): LimitCheck {
  const limit = getPlan(planId).limits[metric];
  if (limit === null) return { allowed: true, limit, used, remaining: null };
  return { allowed: used < limit, limit, used, remaining: Math.max(0, limit - used) };
}
