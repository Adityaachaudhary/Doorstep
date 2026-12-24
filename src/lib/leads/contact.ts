import { LEADS } from "@/config/constants";
import { contactRank, type ContactCandidate } from "@/lib/contacts/select";

/**
 * Who a lead email goes to (T37). Only valid addresses. A person who got `hiddenRecipientSends` or more emails
 * from Doorstep users in 30 days is never picked; one with `busyRecipientSends` or more only when nobody
 * quieter is left. Among the rest: a founder or CEO first (a company that posted no job is best reached at
 * the top), then a leader, then the usual ranking against the user's target role.
 */

export interface LeadContact extends ContactCandidate {
  roleKind?: string | null;
  /** Emails this address got from Doorstep users in the last 30 days. */
  load: number;
}

const ROLE_ORDER: Record<string, number> = { founder: 0, leader: 1, hiring: 2, generic: 4 };

const time = (value: ContactCandidate["foundAt"]) => (value ? new Date(value).getTime() || 0 : 0);

export function pickLeadContact<T extends LeadContact>(contacts: readonly T[], targetRole: string): T | null {
  const ranked = contacts
    .filter((c) => c.emailStatus === "valid" && c.load < LEADS.hiddenRecipientSends)
    .map((c) => ({
      c,
      busy: c.load >= LEADS.busyRecipientSends ? 1 : 0,
      role: ROLE_ORDER[c.roleKind ?? ""] ?? 3,
      rank: contactRank(c, targetRole),
    }))
    .sort(
      (a, b) =>
        a.busy - b.busy ||
        a.role - b.role ||
        a.rank - b.rank ||
        a.c.load - b.c.load ||
        time(b.c.foundAt) - time(a.c.foundAt) ||
        a.c.email.localeCompare(b.c.email),
    );
  return ranked[0]?.c ?? null;
}
