import Link from "next/link";
import { siteConfig } from "@/config/site";

/** Marketing footer (task T28, design.md 5.3): product links (the header hides them below 640 px), free resources (T44), legal, contact. */
export function MarketingFooter() {
  return (
    <footer className="mt-16 border-t border-line bg-surface">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 py-8 text-body-sm text-fg-muted sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <p>
          {siteConfig.name}. Contact:{" "}
          <a className="text-primary underline underline-offset-4" href={`mailto:${siteConfig.contactEmail}`}>
            {siteConfig.contactEmail}
          </a>
        </p>
        <div className="flex flex-wrap gap-x-10 gap-y-4">
          <nav aria-label="Product" className="flex flex-col gap-2">
            <Link href="/how-it-works" className="hover:text-fg">
              How it works
            </Link>
            <Link href="/pricing" className="hover:text-fg">
              Pricing
            </Link>
            <Link href="/signup" className="hover:text-fg">
              Start free
            </Link>
          </nav>
          <nav aria-label="Free resources" className="flex flex-col gap-2">
            <Link href="/ats-checker" className="hover:text-fg">
              ATS resume checker
            </Link>
            <Link href="/hiring" className="hover:text-fg">
              Companies hiring
            </Link>
            <Link href="/cold-email-templates" className="hover:text-fg">
              Cold email templates
            </Link>
            <Link href="/compare" className="hover:text-fg">
              Compare
            </Link>
          </nav>
          <nav aria-label="Legal" className="flex flex-col gap-2">
            <Link href="/terms" className="hover:text-fg">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-fg">
              Privacy
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
