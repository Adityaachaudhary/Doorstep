import Link from "next/link";
import { PlanComparison } from "@/components/features/billing/plan-comparison";
import { Faq, PRODUCT_FAQ } from "@/components/features/marketing/faq";
import { TwoCategories } from "@/components/features/marketing/how-it-works";
import { ProductExcerpt } from "@/components/features/marketing/product-excerpt";
import { buttonVariants } from "@/components/ui/button";
import { type Currency, PRICES_FINAL } from "@/config/plans";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/utils";

/** The page body, rendered with the visitor's currency (D-062). */
export function LandingContent({ currency }: { currency: Currency }) {
  return (
    <>
      <section className="mx-auto grid max-w-[1200px] gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:py-24">
        <div>
          <h1 className="text-h1 sm:text-display">{siteConfig.tagline}</h1>
          <p className="mt-4 max-w-prose text-[18px] leading-7 text-fg-muted">
            Doorstep finds jobs that fit your profile. When it can find the right person, it drafts your
            email. When it cannot, it prepares your resume and cover letter so you can apply. You approve
            every email and submit every application yourself.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className={cn(buttonVariants({ size: "lg" }))}>
              Start free
            </Link>
            <Link href="/how-it-works" className={cn(buttonVariants({ variant: "secondary", size: "lg" }))}>
              See how it works
            </Link>
          </div>
          <p className="mt-4 text-body-sm text-fg-muted">
            Not ready to sign up?{" "}
            <Link href="/start" className="text-primary underline underline-offset-4">
              Answer five questions and see jobs for you
            </Link>
            .
          </p>
        </div>
        <ProductExcerpt />
      </section>

      <section aria-label="Two ways Doorstep handles a job" className="border-y border-line bg-surface">
        <div className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
          <TwoCategories />
        </div>
      </section>

      <section aria-labelledby="plans-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
        <h2 id="plans-heading" className="text-h2">
          Plans
        </h2>
        <p className="mt-2 max-w-prose text-fg-muted">
          Start free and try everything, including a few real emails from your Gmail. Paid plans raise the
          monthly limits.
          {PRICES_FINAL ? null : " Prices and limits are not final."}
        </p>
        <div className="mt-6">
          <PlanComparison currency={currency} />
        </div>
        <div className="mt-4">
          <Link href="/pricing" className={cn(buttonVariants({ variant: "link" }))}>
            See pricing and billing questions
          </Link>
        </div>
      </section>

      <div className="mx-auto max-w-[1200px] border-t border-line px-4 py-14 sm:px-6">
        <Faq items={PRODUCT_FAQ} />
      </div>
    </>
  );
}

/** The closing call to action shared by the free resource and comparison pages (T44). */
export function StartCta({ heading = "Let Doorstep find your next job" }: { heading?: string }) {
  return (
    <section aria-labelledby="start-cta-heading" className="mt-14 border-t border-line pt-10">
      <h2 id="start-cta-heading" className="text-h3">
        {heading}
      </h2>
      <div className="mt-6">
        <TwoCategories />
      </div>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/signup" className={cn(buttonVariants({ size: "lg" }))}>
          Start free
        </Link>
        <Link href="/start" className={cn(buttonVariants({ variant: "secondary", size: "lg" }))}>
          See jobs for you first
        </Link>
      </div>
    </section>
  );
}
