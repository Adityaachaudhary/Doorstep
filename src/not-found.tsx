import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center gap-4 px-4">
      <h1 className="text-h1">Page not found</h1>
      <p className="text-fg-muted">The page you are looking for does not exist or has moved.</p>
      <Link href="/" className={cn(buttonVariants())}>
        Go to the home page
      </Link>
    </main>
  );
}
