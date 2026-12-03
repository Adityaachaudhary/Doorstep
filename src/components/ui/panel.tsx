import type * as React from "react";
import { cn } from "@/lib/utils";

/** Bordered panel for a self-contained object (a job, an email draft, a plan). No shadow. */
export function Panel({ className, ...props }: React.ComponentProps<"section">) {
  return <section className={cn("rounded-panel border border-line bg-surface p-6", className)} {...props} />;
}

export function PanelHeader({
  title,
  action,
  className,
}: {
  title: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "-mx-6 mb-4 flex items-center justify-between gap-4 border-b border-line px-6 pb-4",
        className,
      )}
    >
      <h2 className="text-h3">{title}</h2>
      {action}
    </div>
  );
}
