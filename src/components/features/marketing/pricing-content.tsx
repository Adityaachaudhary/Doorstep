import Link from "next/link";
import { CurrencySwitch, PlanComparison } from "@/components/features/billing/plan-comparison";
import { Faq, PRICING_FAQ } from "@/components/features/marketing/faq";
import { buttonVariants } from "@/components/ui/button";
import { type Currency, PRICES_FINAL } from "@/config/plans";
import { cn } from "@/lib/utils";

/** The page body, rendered with the visitor's currency (D-062). */
export function PricingContent({ currency }: { currency: Currency }) {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6">
      <h1 className="text-h1">Pricing</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        Start on the free plan and try everything, including a few real emails from your own Gmail. Upgrade
        when you need higher monthly limits. Pay monthly or buy a 3-month pack.
      </p>
      {PRICES_FINAL ? null : (
        <p className="mt-2 max-w-prose text-body-sm text-fg-muted">
          Prices and limits are not final. Plans will be confirmed before launch.
        </p>
      )}

      <div className="mt-8 flex flex-col gap-3">
        <CurrencySwitch currency={currency} basePath="/pricing" />
        <PlanComparison currency={currency} />
      </div>
      <p className="mt-2 text-body-sm text-fg-muted">
        Limits are per calendar month and reset on the first day.
      </p>

      <div className="mt-8">
        <Link href="/signup" className={cn(buttonVariants({ size: "lg" }))}>
          Start free
        </Link>
      </div>

      <div className="mt-16">
        <Faq items={PRICING_FAQ} title="Billing questions" />
      </div>
    </div>
  );
}
