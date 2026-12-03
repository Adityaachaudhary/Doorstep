import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { PLAN_ORDER, PLANS, type UsageMetric } from "@/config/plans";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Pricing" };

const ROWS: Array<{ metric: UsageMetric; label: string }> = [
  { metric: "job_searches", label: "Job refreshes per month" },
  { metric: "tailored_applications", label: "Tailored applications per month" },
  { metric: "drafts_generated", label: "Email drafts per month" },
  { metric: "outreach_sent", label: "Emails sent per month" },
  { metric: "ats_checks", label: "ATS checks per month" },
];

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6">
      <h1 className="text-h1">Pricing</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        Prices and limits are not final. Plans will be confirmed before launch.
      </p>

      <div className="mt-8 overflow-x-auto rounded-panel border border-line bg-surface">
        <table className="w-full min-w-[640px] border-collapse text-left text-body-sm">
          <caption className="sr-only">Plan comparison</caption>
          <thead>
            <tr>
              <th scope="col" className="h-12 bg-surface-muted px-4 text-caption font-medium text-fg-muted">
                Plan
              </th>
              {PLAN_ORDER.map((id) => (
                <th key={id} scope="col" className="h-12 bg-surface-muted px-4 text-h4">
                  {PLANS[id].name}
                  <span className="block text-body-sm font-normal text-fg-muted">
                    {PLANS[id].priceUsdMonthly === null
                      ? "Price to be announced"
                      : PLANS[id].priceUsdMonthly === 0
                        ? "Free"
                        : `$${PLANS[id].priceUsdMonthly} per month`}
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
            {ROWS.map((row) => (
              <tr key={row.metric} className="border-t border-line">
                <th scope="row" className="h-[52px] px-4 font-normal text-fg-muted">
                  {row.label}
                </th>
                {PLAN_ORDER.map((id) => (
                  <td key={id} className="tabular px-4">
                    {PLANS[id].limits[row.metric] ?? "Unlimited"}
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
          </tbody>
        </table>
      </div>

      <div className="mt-8">
        <Link href="/signup" className={cn(buttonVariants({ size: "lg" }))}>
          Start free
        </Link>
      </div>
    </div>
  );
}
