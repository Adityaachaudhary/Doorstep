import type { UsageSummary } from "@/server/services/usage";

export function searchUsageText(usage: UsageSummary): string {
  if (usage.limit === null) return `Unlimited job searches on the ${usage.plan.name} plan.`;
  return `${usage.remaining} of ${usage.limit} job searches left this month on the ${usage.plan.name} plan.`;
}
