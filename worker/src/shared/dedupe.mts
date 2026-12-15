// GENERATED from src/lib/jobs-sources/dedupe.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { dedupeHash } from "./normalize.mts";
import type { NormalizedJob, SourceKind } from "./types.mts";

/**
 * Merges the same posting found more than once (task T12). Two jobs are the same when company, title and
 * location match after normalisation (`dedupeHash`, also the unique key of the `jobs` table). The
 * employer's own board wins over an aggregator because it is the original posting; then the longer
 * description wins. Fields the winner lacks are filled from the others.
 */

export type HashedJob = NormalizedJob & { dedupeHash: string };

const KIND_RANK: Record<SourceKind, number> = { ats_public: 0, api: 1, scraper: 2 };

function better(a: NormalizedJob, b: NormalizedJob): NormalizedJob {
  const rank = KIND_RANK[a.sourceKind] - KIND_RANK[b.sourceKind];
  if (rank !== 0) return rank < 0 ? a : b;
  return b.description.length > a.description.length ? b : a;
}

function fillFrom(winner: NormalizedJob, other: NormalizedJob): NormalizedJob {
  return {
    ...winner,
    companyDomain: winner.companyDomain ?? other.companyDomain,
    location: winner.location ?? other.location,
    country: winner.country ?? other.country,
    workMode: winner.workMode ?? other.workMode,
    jobType: winner.jobType ?? other.jobType,
    experienceLevel: winner.experienceLevel ?? other.experienceLevel,
    postedAt:
      winner.postedAt && other.postedAt
        ? new Date(Math.min(winner.postedAt.getTime(), other.postedAt.getTime()))
        : (winner.postedAt ?? other.postedAt),
  };
}

export async function dedupeJobs(jobs: NormalizedJob[]): Promise<HashedJob[]> {
  const byHash = new Map<string, NormalizedJob>();
  for (const job of jobs) {
    const hash = await dedupeHash(job);
    const existing = byHash.get(hash);
    if (!existing) {
      byHash.set(hash, job);
      continue;
    }
    const winner = better(existing, job);
    byHash.set(hash, fillFrom(winner, winner === existing ? job : existing));
  }
  return [...byHash].map(([hash, job]) => ({ ...job, dedupeHash: hash }));
}
