import type { EmailStatus } from "@/types/domain";

/**
 * Picks the contact an Outreach draft goes to (task T15, used by T22). Only `valid` addresses qualify.
 * Ranking, best first: someone hiring for this kind of role (recruiter, talent, hiring manager), then a
 * leader whose title shares a word with the job title (an engineering manager for an engineering job),
 * then any other named contact. Ties go to the most recently found, then alphabetical, so the choice is
 * stable. Returns null when the company has no valid contact.
 */

export interface ContactCandidate {
  id: string;
  email: string;
  emailStatus: EmailStatus;
  fullName?: string | null;
  title?: string | null;
  foundAt?: string | Date | null;
}

const HIRING = /\b(recruit\w*|talent|hiring|people partner|people operations|hr|human resources|staffing)\b/;
const LEADER = /\b(head|director|manager|lead|vp|vice president|chief|founder|co-founder|cto|ceo|cpo)\b/;
const STOP = new Set([
  "and",
  "the",
  "of",
  "for",
  "a",
  "an",
  "in",
  "at",
  "to",
  "senior",
  "junior",
  "sr",
  "jr",
]);

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9+#]+/)
      .filter((w) => w.length > 1 && !STOP.has(w)),
  );

export function contactRank(contact: ContactCandidate, jobTitle: string): number {
  const title = (contact.title ?? "").toLowerCase();
  if (HIRING.test(title)) return 0;
  const jobWords = words(jobTitle);
  const sharesWord = [...words(title)].some((w) => jobWords.has(w));
  if (LEADER.test(title) && sharesWord) return 1;
  if (sharesWord) return 2;
  if (LEADER.test(title)) return 3;
  return contact.fullName ? 4 : 5;
}

const time = (value: ContactCandidate["foundAt"]) => (value ? new Date(value).getTime() || 0 : 0);

export function selectContact<T extends ContactCandidate>(
  contacts: readonly T[],
  job: { title: string },
): T | null {
  const ranked = contacts
    .filter((c) => c.emailStatus === "valid")
    .map((c) => ({ c, rank: contactRank(c, job.title) }))
    .sort(
      (a, b) =>
        a.rank - b.rank || time(b.c.foundAt) - time(a.c.foundAt) || a.c.email.localeCompare(b.c.email),
    );
  return ranked[0]?.c ?? null;
}
