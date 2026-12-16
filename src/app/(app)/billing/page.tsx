import type { Metadata } from "next";
import { headers } from "next/headers";
import { ChoosePlanButton, ManageBillingButton } from "@/components/features/billing/billing-buttons";
import { CurrencySwitch, PlanComparison, USAGE_LABELS } from "@/components/features/billing/plan-comparison";
import { Notice } from "@/components/features/notice";
import { Badge } from "@/components/ui/badge";
import { LocalTime } from "@/components/ui/local-time";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import {
  currencyForCountry,
  formatPrice,
  parseCurrency,
  PLAN_ORDER,
  PLANS,
  PRICES_FINAL,
  type PlanId,
} from "@/config/plans";
import { requireUser } from "@/server/services/auth";
import { getBillingOverview } from "@/server/services/billing";

export const metadata: Metadata = { title: "Billing" };

const STATUS_TEXT = {
  active: "Active",
  trialing: "Trial",
  past_due: "Payment failed",
  canceled: "Cancelled",
  incomplete: "Payment not finished",
} as const;

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const [billing, params, head] = await Promise.all([getBillingOverview(user.id), searchParams, headers()]);
  // Rupees in India and dollars elsewhere (Vercel's country header), unless the user picked one.
  const currency = parseCurrency(params.currency) ?? currencyForCountry(head.get("x-vercel-ip-country"));
  const sub = billing.subscription;
  const paying = sub !== null && (sub.status === "active" || sub.status === "trialing");
  const checkout = typeof params.checkout === "string" ? params.checkout : null;

  const actions: Partial<Record<PlanId, React.ReactNode>> = {};
  for (const id of PLAN_ORDER) {
    if (id === "free" || id === billing.plan.id) continue;
    if (paying || billing.restricted) {
      actions[id] = <ManageBillingButton label="Change in Stripe" />;
      continue;
    }
    const offered = billing.offered[id][currency];
    const price = PLANS[id].prices[currency];
    actions[id] = (
      <div className="flex flex-wrap gap-2">
        <ChoosePlanButton
          plan={id}
          currency={currency}
          interval="month"
          label={`${PLANS[id].name} monthly, ${formatPrice(price.month, currency)}`}
          disabled={!billing.configured || !offered.includes("month")}
        />
        {offered.includes("quarter") ? (
          <ChoosePlanButton
            plan={id}
            currency={currency}
            interval="quarter"
            variant="secondary"
            label={`3 months, ${formatPrice(price.quarter, currency)}`}
            disabled={!billing.configured}
          />
        ) : null}
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Billing"
        description="Your plan, what you have used this month, and payment details."
      />

      <div className="flex flex-col gap-6">
        {checkout === "success" ? (
          <Notice>
            <p>Payment received. Your plan changes as soon as Stripe confirms it, usually within a minute.</p>
          </Notice>
        ) : null}
        {checkout === "cancelled" ? (
          <Notice>
            <p>Checkout was cancelled. Nothing was charged.</p>
          </Notice>
        ) : null}
        {billing.restricted ? (
          <div
            role="alert"
            className="rounded-panel border border-line bg-danger-soft p-4 text-body-sm text-danger"
          >
            <p className="font-semibold">Your last payment did not go through.</p>
            <p className="mt-1">
              Your account uses Free limits until the payment is fixed. Nothing has been deleted: your jobs,
              emails and applications are all still here.
            </p>
            <div className="mt-3">
              <ManageBillingButton label="Update payment details" variant="primary" />
            </div>
          </div>
        ) : null}

        <Panel>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-h3">Current plan: {billing.plan.name}</h2>
            {sub ? (
              <Badge tone={sub.status === "past_due" ? "danger" : paying ? "primary" : "neutral"}>
                {STATUS_TEXT[sub.status]}
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-fg-muted">{billing.plan.summary}</p>
          {paying && sub?.periodEnd ? (
            <p className="mt-2 text-body-sm text-fg-muted">
              Renews or ends on <LocalTime value={sub.periodEnd} />.
            </p>
          ) : null}
          {sub?.hasCustomer && billing.configured && !billing.restricted ? (
            <div className="mt-4">
              <ManageBillingButton />
            </div>
          ) : null}
          {!billing.configured ? (
            <p className="mt-3 text-body-sm text-fg-muted">
              Payments are not set up yet. Paid plans open soon.
            </p>
          ) : null}
        </Panel>

        <Panel>
          <PanelHeader title="This month" />
          <ul className="divide-y divide-line">
            {billing.usage.map(({ metric, summary }) => (
              <li key={metric} className="flex items-center justify-between gap-4 py-2.5 text-body-sm">
                <span>{USAGE_LABELS[metric]}</span>
                <span className="tabular text-fg-muted">
                  {summary.limit === null ? `${summary.used} used` : `${summary.used} of ${summary.limit}`}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-caption text-fg-muted">
            Counts start again on the first day of each month (UTC).
          </p>
        </Panel>

        <section>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-h3">Plans</h2>
            <CurrencySwitch currency={currency} basePath="/billing" />
          </div>
          <PlanComparison current={billing.plan.id} actions={actions} currency={currency} />
          {PRICES_FINAL ? null : (
            <p className="mt-2 text-body-sm text-fg-muted">Prices and limits are not final.</p>
          )}
        </section>
      </div>
    </>
  );
}
