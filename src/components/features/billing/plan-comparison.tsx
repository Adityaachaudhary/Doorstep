import * as React from "react";
import Link from "next/link";
import { type Currency, formatPrice, PLAN_ORDER, PLANS, type PlanId, type UsageMetric } from "@/config/plans";
import { cn } from "@/lib/utils";

export const USAGE_LABELS: Record<UsageMetric, string> = {
  job_searches: "Job refreshes per month",
  tailored_applications: "Tailored applications per month",
  drafts_generated: "Email drafts per month",
  outreach_sent: "Emails sent per month",
  ats_checks: "ATS checks per month",
  leads_unlocked: "Startup leads per month",
};

const METRICS = Object.keys(USAGE_LABELS) as UsageMetric[];

export function priceLabel(id: PlanId, currency: Currency): string {
  const price = PLANS[id].prices[currency];
  if (price.month === 0) return "Free";
  const gst = currency === "inr" ? " incl. GST" : "";
  return `${formatPrice(price.month, currency)} per month${gst}, or ${formatPrice(price.quarter, currency)} for 3 months`;
}

/** Links that switch the prices between rupees and dollars on the same page. */
export function CurrencySwitch({ currency, basePath }: { currency: Currency; basePath: string }) {
  const option = (c: Currency, label: string) =>
    c === currency ? (
      <span className="font-medium text-fg" aria-current="true">
        {label}
      </span>
    ) : (
      <Link href={`${basePath}?currency=${c}`} className="text-primary underline-offset-2 hover:underline">
        {label}
      </Link>
    );
  return (
    <p className="text-body-sm text-fg-muted">
      Prices in {option("inr", "Indian rupees")} or {option("usd", "US dollars")}
    </p>
  );
}

/**
 * Plans as columns, features as rows (design.md 6.13). The current plan's header uses --primary-soft.
 * Used on the public pricing page and, with an action per plan, on the billing page.
 */
export function PlanComparison({
  current,
  actions,
  currency,
}: {
  current?: PlanId;
  actions?: Partial<Record<PlanId, React.ReactNode>>;
  currency: Currency;
}) {
  return (
    <>
      {/* Below 768 px: one card per plan, so no plan hides in a sideways scroll. */}
      <ul className="flex flex-col gap-4 md:hidden" aria-label="Plan comparison">
        {PLAN_ORDER.map((id) => (
          <li
            key={id}
            className={cn(
              "rounded-panel border bg-surface",
              id === current ? "border-primary" : "border-line",
            )}
          >
            <div
              className={cn(
                "rounded-t-panel border-b border-line px-4 py-3",
                id === current ? "bg-primary-soft" : "bg-surface-muted",
              )}
            >
              <p className="text-h4">
                {PLANS[id].name}
                {id === current ? <span className="ml-2 text-caption font-normal">Your plan</span> : null}
              </p>
              <p className="text-body-sm text-fg-muted">{priceLabel(id, currency)}</p>
            </div>
            <div className="flex flex-col gap-3 px-4 py-3 text-body-sm">
              <p>{PLANS[id].summary}</p>
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
                {METRICS.map((metric) => (
                  <React.Fragment key={metric}>
                    <dt className="text-fg-muted">{USAGE_LABELS[metric]}</dt>
                    <dd className="tabular text-right">{PLANS[id].limits[metric] ?? "Unlimited"}</dd>
                  </React.Fragment>
                ))}
                <dt className="text-fg-muted">Daily send cap</dt>
                <dd className="tabular text-right">
                  {PLANS[id].maxDailySendCap === 0 ? "No sending" : PLANS[id].maxDailySendCap}
                </dd>
              </dl>
              {actions?.[id] ? <div>{actions[id]}</div> : null}
            </div>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-panel border border-line bg-surface md:block">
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
                  <span className="block text-body-sm font-normal text-fg-muted">
                    {priceLabel(id, currency)}
                  </span>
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
    </>
  );
}
