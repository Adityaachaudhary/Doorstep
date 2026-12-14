import type * as React from "react";
import { PLAN_ORDER, PLANS, type PlanId, type UsageMetric } from "@/config/plans";
import { cn } from "@/lib/utils";

export const USAGE_LABELS: Record<UsageMetric, string> = {
  job_searches: "Job refreshes per month",
  tailored_applications: "Tailored applications per month",
  drafts_generated: "Email drafts per month",
  outreach_sent: "Emails sent per month",
  ats_checks: "ATS checks per month",
};

const METRICS = Object.keys(USAGE_LABELS) as UsageMetric[];

export function priceLabel(id: PlanId): string {
  const price = PLANS[id].priceUsdMonthly;
  if (price === null) return "Price to be announced";
  return price === 0 ? "Free" : `$${price} per month`;
}

/**
 * Plans as columns, features as rows (design.md 6.13). The current plan's header uses --primary-soft.
 * Used on the public pricing page and, with an action per plan, on the billing page.
 */
export function PlanComparison({
  current,
  actions,
}: {
  current?: PlanId;
  actions?: Partial<Record<PlanId, React.ReactNode>>;
}) {
  return (
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table className="w-full min-w-[640px] border-collapse text-left text-body-sm">
        <caption className="sr-only">Plan comparison</caption>
        <thead>
          <tr>
            <th scope="col" className="h-12 bg-surface-muted px-4 text-caption font-medium text-fg-muted">
              Plan
            </th>
            {PLAN_ORDER.map((id) => (
              <th
                key={id}
                scope="col"
                className={cn(
                  "h-12 px-4 py-2 text-h4",
                  id === current ? "bg-primary-soft" : "bg-surface-muted",
                )}
              >
                {PLANS[id].name}
                {id === current ? <span className="sr-only"> (your plan)</span> : null}
                <span className="block text-body-sm font-normal text-fg-muted">{priceLabel(id)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-t border-line">
            <th scope="row" className="h-[52px] px-4 font-normal text-fg-muted">
              What you get
            </th>
            {PLAN_ORDER.map((id) => (
              <td key={id} className="px-4 py-3 align-top">
                {PLANS[id].summary}
              </td>
            ))}
          </tr>
          {METRICS.map((metric) => (
            <tr key={metric} className="border-t border-line">
              <th scope="row" className="h-[52px] px-4 font-normal text-fg-muted">
                {USAGE_LABELS[metric]}
              </th>
              {PLAN_ORDER.map((id) => (
                <td key={id} className="tabular px-4">
                  {PLANS[id].limits[metric] ?? "Unlimited"}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-t border-line">
            <th scope="row" className="h-[52px] px-4 font-normal text-fg-muted">
              Daily send cap
            </th>
            {PLAN_ORDER.map((id) => (
              <td key={id} className="tabular px-4">
                {PLANS[id].maxDailySendCap === 0 ? "No sending" : PLANS[id].maxDailySendCap}
              </td>
            ))}
          </tr>
          {actions ? (
            <tr className="border-t border-line">
              <th scope="row" className="px-4 font-normal text-fg-muted">
                <span className="sr-only">Choose</span>
              </th>
              {PLAN_ORDER.map((id) => (
                <td key={id} className="px-4 py-3">
                  {actions[id] ?? null}
                </td>
              ))}
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
