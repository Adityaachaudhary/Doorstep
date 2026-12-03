import type * as React from "react";
import { cn } from "@/lib/utils";

/** One heading that says what is missing, one sentence on what to do, one action. No illustrations. */
export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-3 rounded-panel border border-line bg-surface p-6",
        className,
      )}
    >
      <h3 className="text-h3">{title}</h3>
      {description ? <p className="max-w-prose text-fg-muted">{description}</p> : null}
      {action}
    </div>
  );
}
