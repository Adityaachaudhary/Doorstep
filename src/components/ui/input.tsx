import type * as React from "react";
import { cn } from "@/lib/utils";

export const controlClasses =
  "w-full rounded-control border border-line-strong bg-surface px-3 text-body text-fg placeholder:text-fg-subtle focus-visible:border-primary aria-[invalid=true]:border-danger disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-fg-subtle";

export function Input({ className, type = "text", ...props }: React.ComponentProps<"input">) {
  return <input type={type} className={cn(controlClasses, "h-10", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(controlClasses, "min-h-24 py-2", className)} {...props} />;
}

/** Native select styled to the tokens (accessible and works everywhere). */
export function Select({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <select className={cn(controlClasses, "h-10 pr-8", className)} {...props}>
      {children}
    </select>
  );
}
