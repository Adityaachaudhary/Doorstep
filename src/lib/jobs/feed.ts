import type { StatusFilter } from "@/lib/jobs/filters";
import type { MatchState } from "@/types/domain";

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
