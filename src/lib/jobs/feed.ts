import type { StatusFilter } from "@/lib/jobs/filters";
import type { MatchState } from "@/types/domain";

/** Adzuna's licence: every Adzuna listing shown carries its name linked to its site (docs/Memory.md, D-035). */
export const ADZUNA_CREDIT_URL = "https://www.adzuna.co.in";

/**
 * Sources whose terms require a visible credit beside each job (docs/Memory.md, D-035 and D-060): the
 * name, linked to the source with a followed link (no "nofollow"; Remote OK asks for that explicitly).
 */
export const SOURCE_CREDITS: Record<string, { label: string; href: string }> = {
  adzuna: { label: "Jobs by Adzuna", href: ADZUNA_CREDIT_URL },
  himalayas: { label: "Jobs via Himalayas", href: "https://himalayas.app" },
  remoteok: { label: "Jobs via Remote OK", href: "https://remoteok.com" },
  hackernews: { label: "From Hacker News", href: "https://news.ycombinator.com" },
};

export function sourceCredit(source: string | null | undefined): { label: string; href: string } | null {
  return source ? (SOURCE_CREDITS[source] ?? null) : null;
}

/** Feed rows as the list holds them; only the fields these helpers read. */
interface Row {
  job_id: string;
}

/** Would a job in this state still be listed under the status filter? */
export function visibleUnder(status: StatusFilter, state: MatchState): boolean {
  if (status === "active") return state !== "hidden";
  if (status === "acted") return true;
  return status === state;
}

/** Merges pages in order and drops repeats (a refreshed first page can overlap a loaded page). */
export function mergePages<T extends Row>(pages: T[][]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const page of pages) {
    for (const item of page) {
      if (seen.has(item.job_id)) continue;
      seen.add(item.job_id);
      out.push(item);
    }
  }
  return out;
}
