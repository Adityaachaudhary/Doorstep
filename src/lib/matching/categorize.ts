import type { EmailStatus, JobRoute } from "@/types/domain";

export type LookupStatus = "pending" | "found" | "not_found" | "error";

export interface RouteInput {
  /** Null when the job has no company with a domain: no contact can be looked up for it. */
  lookupStatus: LookupStatus | null;
  contacts: Array<{ emailStatus: EmailStatus }>;
  /** When the job first entered a user's feed (its oldest match), for the pending timeout. */
  firstMatchedAt: Date;
  now?: Date;
  maxPendingHours: number;
}

/**
 * Decide the job category (docs/appflow.md section 6). The database applies the same rule in
 * `finalize_company_lookup`, `apply_known_routes` and `expire_pending_routes` (migration 0016).
 * - outreach: the company has at least one contact with email_status = valid
 * - direct_apply: the lookup finished without a valid contact, or the job has no company domain, or it
 *   has been pending for `maxPendingHours` since it entered a feed
 * - pending: the lookup has not finished (or failed and will be tried again) and the timeout has not passed
 */
export function decideRoute(input: RouteInput): JobRoute {
  const now = input.now ?? new Date();
  if (input.contacts.some((c) => c.emailStatus === "valid")) return "outreach";
  if (input.lookupStatus === null) return "direct_apply";
  if (input.lookupStatus === "found" || input.lookupStatus === "not_found") return "direct_apply";

  const pendingHours = (now.getTime() - input.firstMatchedAt.getTime()) / 3_600_000;
  return pendingHours >= input.maxPendingHours ? "direct_apply" : "pending";
}
