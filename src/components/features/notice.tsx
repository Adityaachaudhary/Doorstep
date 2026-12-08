import type * as React from "react";

/** Plain notice box for states that need the user's attention (design.md: accent-soft background). */
export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-panel border border-line bg-accent-soft p-4 text-body-sm text-fg"
    >
      {children}
    </div>
  );
}
