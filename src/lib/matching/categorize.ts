import type { EmailStatus, JobRoute } from "@/types/domain";

export type LookupStatus = "pending" | "found" | "not_found" | "error";

export interface RouteInput {
  lookupStatus: LookupStatus;
  contacts: Array<{ emailStatus: EmailStatus }>;
  /** When the job entered the feed, for the pending timeout. */
  jobFetchedAt: Date;
  now?: Date;
  maxPendingHours: number;
}

/**
 * Decide the job category (docs/appflow.md section 6).
 * - outreach: the company has at least one contact with email_status = valid
 * - direct_apply: otherwise, including when a lookup is still pending past the timeout
 * - pending: lookup not finished yet and the timeout has not passed
 */
export function decideRoute(input: RouteInput): JobRoute {
  const now = input.now ?? new Date();
  const hasValidContact = input.contacts.some((c) => c.emailStatus === "valid");
  if (hasValidContact) return "outreach";

  if (input.lookupStatus === "found") {
    // Found but nothing valid: treat as no usable contact.
    return "direct_apply";
  }
  if (input.lookupStatus === "not_found" || input.lookupStatus === "error") return "direct_apply";

  const pendingHours = (now.getTime() - input.jobFetchedAt.getTime()) / 3_600_000;
  return pendingHours >= input.maxPendingHours ? "direct_apply" : "pending";
}
