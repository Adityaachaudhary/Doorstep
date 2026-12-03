import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function MarketingHeader() {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />
        <nav aria-label="Site" className="flex items-center gap-1 sm:gap-2">
          <Link
            href="/how-it-works"
            className="hidden px-3 text-body-sm font-semibold text-fg-muted hover:text-fg sm:inline"
          >
            How it works
          </Link>
          <Link
            href="/pricing"
            className="hidden px-3 text-body-sm font-semibold text-fg-muted hover:text-fg sm:inline"
          >
            Pricing
          </Link>
          <ThemeToggle />
          <Link href="/login" className={cn(buttonVariants({ variant: "secondary", size: "md" }))}>
            Log in
          </Link>
          <Link
            href="/signup"
            className={cn(buttonVariants({ variant: "primary", size: "md" }), "hidden sm:inline-flex")}
          >
            Start free
          </Link>
        </nav>
      </div>
    </header>
  );
}
