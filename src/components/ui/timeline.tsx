import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TimelineStep {
  label: string;
  state: "done" | "current" | "pending" | "failed";
  timestamp?: string;
  detail?: string;
}

/** Status timeline: solid circles joined by a 2 px line. The product's signature element. */
export function Timeline({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol className="flex flex-col">
      {steps.map((step, index) => (
        <li key={step.label} className="relative flex gap-3 pb-6 last:pb-0">
          {index < steps.length - 1 ? (
            <span aria-hidden="true" className="absolute top-3 left-[5px] h-full w-0.5 bg-line" />
          ) : null}
          <span
            aria-hidden="true"
            className={cn(
              "relative mt-1 flex size-3 shrink-0 items-center justify-center rounded-full",
              step.state === "done" && "bg-success",
              step.state === "current" && "bg-primary",
              step.state === "failed" && "bg-danger",
              step.state === "pending" && "border-2 border-line-strong bg-surface",
            )}
          >
            {step.state === "done" ? <Check className="size-2 text-on-primary" strokeWidth={4} /> : null}
            {step.state === "failed" ? <X className="size-2 text-on-primary" strokeWidth={4} /> : null}
          </span>
          <div>
            <p className={cn("text-body-sm font-semibold", step.state === "pending" && "text-fg-muted")}>
              {step.label}
              <span className="sr-only"> ({step.state})</span>
            </p>
            {step.timestamp ? <p className="text-caption text-fg-muted">{step.timestamp}</p> : null}
            {step.detail ? <p className="mt-0.5 text-body-sm text-danger">{step.detail}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
