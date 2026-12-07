import Link from "next/link";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const ONBOARDING_STEPS = [
  { id: 1, label: "Preferences" },
  { id: 2, label: "Resume" },
  { id: 3, label: "LinkedIn" },
  { id: 4, label: "Review profile" },
  { id: 5, label: "Finding jobs" },
] as const;

/** A real sequence, so numbering is appropriate here (docs/design.md section 6.13). */
export function Stepper({ current, completed }: { current: number; completed: number[] }) {
  return (
    <ol className="mb-8 flex flex-wrap gap-x-6 gap-y-2" aria-label="Onboarding steps">
      {ONBOARDING_STEPS.map((step) => {
        const done = completed.includes(step.id);
        const active = step.id === current;
        return (
          <li key={step.id}>
            <Link
              href={`/onboarding?step=${step.id}`}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 text-body-sm font-semibold",
                active ? "text-fg" : "text-fg-muted hover:text-fg",
              )}
            >
              <span
                className={cn(
                  "tabular flex size-6 items-center justify-center rounded-full text-caption",
                  done && "bg-success text-on-primary",
                  !done && active && "bg-primary text-on-primary",
                  !done && !active && "border border-line-strong bg-surface",
                )}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : step.id}
              </span>
              {step.label}
              {done ? <span className="sr-only">, done</span> : null}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
