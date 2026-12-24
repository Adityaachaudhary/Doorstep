import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-tag px-2 py-0.5 text-caption whitespace-nowrap",
  {
    variants: {
      tone: {
        neutral: "bg-surface-muted text-fg-muted",
        strong: "bg-surface-muted text-fg",
        info: "bg-info-soft text-info",
        accent: "bg-accent-soft text-accent",
        success: "bg-success-soft text-success",
        danger: "bg-danger-soft text-danger",
        primary: "bg-primary-soft text-primary",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export interface BadgeProps extends React.ComponentProps<"span">, VariantProps<typeof badgeVariants> {}

/** Status badge: soft background, matching text, and a dot. Never convey status by colour alone. */
export function Badge({ className, tone, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

type Tone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

/** Status to label and tone map (docs/design.md section 6.5). */
export const STATUS_BADGES: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  approved: { label: "Approved", tone: "info" },
  sending: { label: "Sending", tone: "info" },
  sent: { label: "Sent", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  replied: { label: "Replied", tone: "success" },
  bounced: { label: "Bounced", tone: "danger" },
  preparing: { label: "Preparing", tone: "info" },
  ready_for_review: { label: "Ready for review", tone: "accent" },
  applied: { label: "Applied", tone: "success" },
  valid: { label: "Valid", tone: "success" },
  risky: { label: "Risky", tone: "accent" },
  invalid: { label: "Invalid", tone: "danger" },
  outreach: { label: "Outreach", tone: "primary" },
  direct_apply: { label: "Apply directly", tone: "strong" },
  pending: { label: "Checking for a contact", tone: "neutral" },
};

export function StatusBadge({ status }: { status: string }) {
  const entry = STATUS_BADGES[status] ?? { label: status, tone: "neutral" as Tone };
  return <Badge tone={entry.tone}>{entry.label}</Badge>;
}
