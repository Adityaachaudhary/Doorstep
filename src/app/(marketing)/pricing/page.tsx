import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { PlanComparison } from "@/components/features/billing/plan-comparison";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Pricing" };

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6">
      <h1 className="text-h1">Pricing</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        Prices and limits are not final. Plans will be confirmed before launch.
      </p>

      <div className="mt-8">
        <PlanComparison />
      </div>

      <div className="mt-8">
        <Link href="/signup" className={cn(buttonVariants({ size: "lg" }))}>
          Start free
        </Link>
      </div>
    </div>
  );
}
