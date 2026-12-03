import type * as React from "react";
import { cn } from "@/lib/utils";

/** Wide tables scroll inside their own container so the page never scrolls sideways. */
export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table className={cn("w-full border-collapse text-left text-body-sm", className)} {...props} />
    </div>
  );
}

export const THead = (props: React.ComponentProps<"thead">) => (
  <thead className="bg-surface-muted" {...props} />
);
export const TBody = (props: React.ComponentProps<"tbody">) => <tbody {...props} />;
export const TR = ({ className, ...props }: React.ComponentProps<"tr">) => (
  <tr className={cn("border-t border-line first:border-t-0 hover:bg-surface-muted", className)} {...props} />
);
export const TH = ({ className, ...props }: React.ComponentProps<"th">) => (
  <th className={cn("h-10 px-4 text-caption font-medium text-fg-muted", className)} {...props} />
);
export const TD = ({ className, ...props }: React.ComponentProps<"td">) => (
  <td className={cn("h-[52px] px-4 align-middle", className)} {...props} />
);
