import Link from "next/link";
import { cn } from "@/lib/utils";

/** Solid arched doorway mark (docs/design.md section 9). No gradients, shadows or effects. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      className={cn("size-6 text-primary", className)}
      aria-hidden="true"
    >
      <path d="M4 22V11a8 8 0 0 1 16 0v11h-4.5v-5.5a3.5 3.5 0 0 0-7 0V22z" fill="currentColor" />
    </svg>
  );
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn("inline-flex items-center gap-2 text-h4 font-bold", className)}
      aria-label="Doorstep home"
    >
      <LogoMark />
      <span>Doorstep</span>
    </Link>
  );
}
