// GENERATED from src/lib/contacts/clean.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { EmailStatus } from "./domain.ts";
import { MOCK_EMAIL_TLD } from "./contacts-mock.ts";
import type { ContactRoleKind, FoundContact } from "./contacts-types.ts";

/**
 * Checks provider output before it is stored (task T15). Provider data is untrusted: every address must be
 * well formed and belong to the company's own domain (or a subdomain), so a wrong or hostile answer can
 * never route a user's email to an unrelated address. The mock provider may only use the reserved
 * ".example" domain. Duplicates are merged (the best status wins) and at most `max` are kept, valid first.
 */

const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const STATUSES: readonly EmailStatus[] = ["valid", "risky", "unknown", "invalid"];
const RANK: Record<EmailStatus, number> = { valid: 0, risky: 1, unknown: 2, invalid: 3 };

export interface CleanOptions {
  companyDomain: string;
  providerId: string;
  max: number;
}

const cleanText = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const text = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text ? text.slice(0, 200) : undefined;
};

const ROLE_KINDS: readonly ContactRoleKind[] = ["founder", "leader", "hiring", "generic"];

/** An ISO date or time, or undefined. */
const cleanDate = (value: unknown): string | undefined =>
  typeof value === "string" && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : undefined;

/** An http(s) page address (shown to the user as a link) or the bare service name "hunter.io". */
function cleanFoundFrom(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text === "hunter.io") return text;
  if (text.length > 500 || /[\u0000- ]/.test(text)) return undefined;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function domainAllowed(emailDomain: string, opts: CleanOptions): boolean {
  if (opts.providerId === "mock") return emailDomain.endsWith(MOCK_EMAIL_TLD);
  const company = opts.companyDomain.toLowerCase().replace(/^www\./, "");
  return emailDomain === company || emailDomain.endsWith(`.${company}`);
}

export function cleanContacts(found: readonly FoundContact[], opts: CleanOptions): FoundContact[] {
  const byEmail = new Map<string, FoundContact>();
  for (const contact of found) {
    const email = typeof contact?.email === "string" ? contact.email.trim().toLowerCase() : "";
    if (email.length > 254 || !EMAIL_RE.test(email)) continue;
    if (!domainAllowed(email.slice(email.lastIndexOf("@") + 1), opts)) continue;
    const emailStatus: EmailStatus = STATUSES.includes(contact.emailStatus) ? contact.emailStatus : "unknown";
    const cleaned: FoundContact = {
      email,
      emailStatus,
      fullName: cleanText(contact.fullName),
      title: cleanText(contact.title),
      source: opts.providerId,
      roleKind: ROLE_KINDS.includes(contact.roleKind as ContactRoleKind) ? contact.roleKind : undefined,
      verifiedAt: cleanDate(contact.verifiedAt),
      foundFrom: cleanFoundFrom(contact.foundFrom),
    };
    const existing = byEmail.get(email);
    if (!existing || RANK[emailStatus] < RANK[existing.emailStatus]) {
      byEmail.set(email, {
        ...cleaned,
        fullName: cleaned.fullName ?? existing?.fullName,
        title: cleaned.title ?? existing?.title,
        roleKind: cleaned.roleKind ?? existing?.roleKind,
        foundFrom: cleaned.foundFrom ?? existing?.foundFrom,
      });
    }
  }
  return [...byEmail.values()]
    .sort((a, b) => RANK[a.emailStatus] - RANK[b.emailStatus] || a.email.localeCompare(b.email))
    .slice(0, Math.max(0, opts.max));
}
