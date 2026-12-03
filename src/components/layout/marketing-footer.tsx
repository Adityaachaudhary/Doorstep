import Link from "next/link";
import { siteConfig } from "@/config/site";

export function MarketingFooter() {
  return (
    <footer className="mt-16 border-t border-line bg-surface">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 py-8 text-body-sm text-fg-muted sm:px-6">
        <p>
          {siteConfig.name}. Contact:{" "}
          <a className="text-primary underline underline-offset-4" href={`mailto:${siteConfig.contactEmail}`}>
            {siteConfig.contactEmail}
          </a>
        </p>
        <nav aria-label="Legal" className="flex gap-4">
          <Link href="/terms" className="hover:text-fg">
            Terms
          </Link>
          <Link href="/privacy" className="hover:text-fg">
            Privacy
          </Link>
        </nav>
      </div>
    </footer>
  );
}
