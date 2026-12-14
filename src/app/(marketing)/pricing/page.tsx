import type { Metadata } from "next";
import Link from "next/link";
import { PlanComparison } from "@/components/features/billing/plan-comparison";
import { Faq, PRICING_FAQ } from "@/components/features/marketing/faq";
import { buttonVariants } from "@/components/ui/button";
import { PRICES_FINAL } from "@/config/plans";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Pricing" };

/** Pricing (task T28). Plans and limits come from config/plans.ts only. */
export default function PricingPage() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6">
      <h1 className="text-h1">Pricing</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        Start on the free plan. Upgrade when you want to send emails or need higher monthly limits.
      </p>
      {PRICES_FINAL ? null : (
        <p className="mt-2 max-w-prose text-body-sm text-fg-muted">
          Prices and limits are not final. Plans will be confirmed before launch.
        </p>
      )}

      <div className="mt-8">
        <PlanComparison />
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
