import type * as React from "react";
import { cn } from "@/lib/utils";

/** Solid block with an opacity pulse. No shimmer gradients. */
export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "rounded-control bg-surface-muted [animation:doorstep-pulse_1.2s_ease-in-out_infinite]",
        className,
      )}
      {...props}
    />
  );
}
