// GENERATED from src/lib/matching/run-search.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SEARCH, LEADS, PREPARATION, TARGET_COMPANIES } from "./constants.ts";
import { dedupeJobs } from "./dedupe.ts";
import { sha256Hex } from "./normalize.ts";
import type { UpsertCounts } from "./sync.ts";
import { syncErrorReason } from "./sync.ts";
import type { HashedJob } from "./dedupe.ts";
import type { JobSearchQuery, JobSource, NormalizedJob } from "./types.ts";
import { scoreLead, type ScorableLead } from "./leads-score.ts";
import { scoreJob } from "./score.ts";
import type { Preferences, SearchProfile } from "./search-profile.ts";

/**
 * Per-user job search (task T14, Architecture.md 5.3 and 5.4). Runtime-neutral: the `run-job-search` Edge
 * Function runs it with the Supabase store (search-store.ts); tests use an in-memory one.
 *
 * One run: 1. read the user's search profile and preferences; 2. send the profile's queries to query
 * sources (aggregator APIs), skipping identical queries sent recently, and save what they return in the
 * shared jobs table; 3. take candidate jobs from the shared table (filled by the global sync and step 2)
 * by full-text match on the target titles; 4. score each with the deterministic scorer and save the ones
 * above the minimum as job_matches; 5. finish the run, which notifies the user. A failing source is
 * skipped; anything else fails the run, which gives the counted search back.
 */

export type SearchStage = "searching" | "matching";

export interface ClaimedRun {
  id: string;
  userId: string;
}

export interface CandidateJob {
  id: string;
  title: string;
  description: string;
  location: string | null;
  workMode: string | null;
  jobType: string | null;
  experienceLevel: string | null;
  postedAt: Date | null;
}

export interface RunFinish {
  status: "completed" | "failed";
  jobsFound: number;
  matchesCreated: number;
  query: Record<string, unknown> | null;
  errorCode: string | null;
}

export interface SearchRunStore {
  getInput(userId: string): Promise<unknown>;
  setStage(runId: string, stage: SearchStage): Promise<void>;
  isQueryFresh(source: string, queryHash: string, hours: number): Promise<boolean>;
  recordQuery(source: string, queryHash: string, jobCount: number): Promise<void>;
  upsertJobs(jobs: HashedJob[]): Promise<UpsertCounts>;
  candidates(terms: string[], limit: number, maxAgeDays: number): Promise<CandidateJob[]>;
  saveMatches(userId: string, matches: Array<{ jobId: string; score: number }>): Promise<number>;
  /** Jobs at the user's own target companies (T40). Optional: a store without them skips the step. */
  targetCompanyJobs?(userId: string, limit: number, maxAgeDays: number): Promise<CandidateJob[]>;
  /** Company leads (T37). Optional: a store without them matches jobs only. */
  leadCandidates?(maxAgeDays: number, limit: number): Promise<ScorableLead[]>;
  saveLeadMatches?(
    userId: string,
    matches: Array<{ leadId: string; score: number; reasons: string[] }>,
  ): Promise<number>;
  finish(runId: string, result: RunFinish): Promise<void>;
  /** Housekeeping for the Cron function: fail stuck runs, queue scheduled refreshes, claim queued runs. */
  recoverStuck(searchMinutes: number, prepareMinutes: number): Promise<void>;
  queueScheduled(everyHours: number, limit: number): Promise<number>;
  claim(limit: number): Promise<ClaimedRun[]>;
}

const level = z.enum(["student", "entry", "mid", "senior"]);
const workMode = z.enum(["remote", "hybrid", "onsite"]);
const jobType = z.enum(["full_time", "part_time", "internship", "contract"]);
const strings = z.array(z.string()).catch([]);

const querySchema = z.object({
  keywords: strings,
  locations: strings,
  workModes: z.array(workMode).optional().catch(undefined),
  jobTypes: z.array(jobType).optional().catch(undefined),
  postedWithinDays: z.number().int().positive().optional().catch(undefined),
});

/** The stored search profile is our own JSON, but it is read defensively: a bad field is dropped. */
export const storedSearchProfileSchema = z.object({
  titles: strings,
  skills: strings,
  keywords: strings,
  locations: strings,
  seniority: level.nullable().catch(null),
  queries: z.array(querySchema).catch([]),
});

const inputSchema = z.object({
  search_profile: z.unknown(),
  search_profile_ready: z.boolean(),
  target_roles: strings,
  target_locations: strings,
  work_modes: z.array(workMode).catch([]),
  job_types: z.array(jobType).catch([]),
  experience_level: level.nullable().catch(null),
});

export interface SearchInput {
  profile: SearchProfile;
  preferences: Preferences;
}

/** Null when the user has no confirmed search profile (step 4 not done). */
export function parseSearchInput(raw: unknown): SearchInput | null {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.search_profile_ready) return null;
  const profile = storedSearchProfileSchema.safeParse(parsed.data.search_profile ?? {});
  if (!profile.success) return null;
  return {
    profile: profile.data,
    preferences: {
      targetRoles: parsed.data.target_roles,
      targetLocations: parsed.data.target_locations,
      workModes: parsed.data.work_modes,
      jobTypes: parsed.data.job_types,
      experienceLevel: parsed.data.experience_level,
    },
  };
}

/** Same query to the same source gives the same hash: keywords and places ignore case, order and spaces. */
export async function queryHash(source: string, query: JobSearchQuery): Promise<string> {
  const norm = (values: string[] | undefined) =>
    [
      ...new Set((values ?? []).map((v) => v.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean)),
    ].sort();
  return sha256Hex(
    JSON.stringify({
      source,
      keywords: norm(query.keywords),
      locations: norm(query.locations),
      workModes: norm(query.workModes),
      jobTypes: norm(query.jobTypes),
      postedWithinDays: query.postedWithinDays ?? null,
    }),
  );
}

/** Words the candidate search uses: target titles (each title's words must all match). */
export function matchTerms(input: SearchInput): string[] {
  const titles = input.profile.titles.length ? input.profile.titles : input.preferences.targetRoles;
  const seen = new Set<string>();
  return titles
    .map((t) => t.trim())
    .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    .slice(0, 8);
}

interface SourceReport {
  source: string;
  queries: number;
  cached: number;
  fetched: number;
  errors: number;
}

async function searchSources(
  sources: JobSource[],
  queries: JobSearchQuery[],
  store: SearchRunStore,
): Promise<SourceReport[]> {
  const reports: SourceReport[] = [];
  for (const source of sources) {
    if (!source.search) continue;
    const report: SourceReport = { source: source.id, queries: 0, cached: 0, fetched: 0, errors: 0 };
    reports.push(report);
    for (const query of queries.slice(0, JOB_SEARCH.maxQueriesPerRun)) {
      report.queries += 1;
      try {
        const hash = await queryHash(source.id, query);
        if (await store.isQueryFresh(source.id, hash, JOB_SEARCH.queryCacheHours)) {
          report.cached += 1;
          continue;
        }
        const found: NormalizedJob[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < JOB_SEARCH.maxSourcePages; page += 1) {
          const result = await source.search(query, cursor);
          found.push(...result.jobs);
          report.errors += result.errors ?? 0;
          cursor = result.nextCursor;
          if (!cursor) break;
        }
        report.fetched += found.length;
        const jobs = await dedupeJobs(found);
        for (let i = 0; i < jobs.length; i += 200) await store.upsertJobs(jobs.slice(i, i + 200));
        await store.recordQuery(source.id, hash, found.length);
      } catch {
        // One failing source or query never stops the search: the shared table still has jobs.
        report.errors += 1;
      }
    }
  }
  return reports;
}

/**
 * Lead matches for this user (T37). Runs on every search; a failure here never fails the job search, it is
 * only reported. Saving an empty list removes the user's unsaved lead matches that no longer fit.
 */
export async function matchLeads(
  userId: string,
  input: SearchInput,
  store: SearchRunStore,
  now: Date,
): Promise<{ candidates: number; matched: number; created: number } | { error: string } | null> {
  if (!store.leadCandidates || !store.saveLeadMatches) return null;
  try {
    const leads = await store.leadCandidates(LEADS.maxSignalAgeDays, LEADS.candidateLimit);
    const matches = leads
      .map((lead) => ({ lead, result: scoreLead(lead, input.profile, input.preferences, now) }))
      .filter(
        (m): m is { lead: ScorableLead; result: NonNullable<typeof m.result> } =>
          m.result !== null && m.result.score >= LEADS.minMatchScore,
      )
      .sort((a, b) => b.result.score - a.result.score)
      .slice(0, LEADS.maxMatchesPerRun)
      .map((m) => ({ leadId: m.lead.id, score: m.result.score, reasons: m.result.reasons }));
    const created = await store.saveLeadMatches(userId, matches);
    return { candidates: leads.length, matched: matches.length, created };
  } catch (error) {
    return { error: syncErrorReason(error) };
  }
}

export interface RunOutcome {
  runId: string;
  status: "completed" | "failed";
  candidates: number;
  matchesCreated: number;
  errorCode: string | null;
}

export async function processSearchRun(
  run: ClaimedRun,
  deps: { sources: JobSource[]; store: SearchRunStore; now?: Date },
): Promise<RunOutcome> {
  const { store, sources } = deps;
  const fail = async (errorCode: string): Promise<RunOutcome> => {
    try {
      await store.finish(run.id, {
        status: "failed",
        jobsFound: 0,
        matchesCreated: 0,
        query: null,
        errorCode,
      });
    } catch {
      // The stuck-run recovery fails and refunds it later.
    }
    return { runId: run.id, status: "failed", candidates: 0, matchesCreated: 0, errorCode };
  };

  try {
    const input = parseSearchInput(await store.getInput(run.userId));
    if (!input) return await fail("no_profile");
    const terms = matchTerms(input);
    if (!terms.length) return await fail("no_profile");

    await store.setStage(run.id, "searching");
    const sourceReports = await searchSources(sources, input.profile.queries, store);

    await store.setStage(run.id, "matching");
    const candidates = await store.candidates(
      terms,
      JOB_SEARCH.candidateLimit,
      JOB_SEARCH.maxCandidateAgeDays,
    );
    // Jobs at companies the user added (T40) are scored like any job, with a small bonus.
    const targetJobs = store.targetCompanyJobs
      ? await store
          .targetCompanyJobs(run.userId, TARGET_COMPANIES.jobLimit, JOB_SEARCH.maxCandidateAgeDays)
          .catch(() => [] as CandidateJob[])
      : [];
    const targetIds = new Set(targetJobs.map((j) => j.id));
    const seen = new Set(candidates.map((j) => j.id));
    const pool = [...candidates, ...targetJobs.filter((j) => !seen.has(j.id))];
    const now = deps.now ?? new Date();
    const scored = pool
      .map((job) => {
        const base = scoreJob(job, input.profile, input.preferences, now).score;
        const score = targetIds.has(job.id) ? Math.min(100, base + TARGET_COMPANIES.jobBonus) : base;
        return { jobId: job.id, score };
      })
      .filter((m) => m.score >= JOB_SEARCH.minMatchScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, JOB_SEARCH.maxMatchesPerRun);
    const matchesCreated = scored.length ? await store.saveMatches(run.userId, scored) : 0;
    const leads = await matchLeads(run.userId, input, store, now);

    await store.finish(run.id, {
      status: "completed",
      jobsFound: scored.length,
      matchesCreated,
      query: {
        terms,
        candidates: candidates.length,
        targetJobs: targetJobs.length,
        sources: sourceReports,
        leads,
      },
      errorCode: null,
    });
    return {
      runId: run.id,
      status: "completed",
      candidates: candidates.length,
      matchesCreated,
      errorCode: null,
    };
  } catch (error) {
    return fail(syncErrorReason(error));
  }
}

export interface BatchSummary {
  queuedScheduled: number;
  runs: RunOutcome[];
  housekeepingFailed: boolean;
}

/** One Cron call: housekeeping, then up to `runsPerCall` queued searches, one after another. */
export async function runSearchBatch(deps: {
  sources: JobSource[];
  store: SearchRunStore;
}): Promise<BatchSummary> {
  const { store } = deps;
  let queuedScheduled = 0;
  let housekeepingFailed = false;
  try {
    await store.recoverStuck(JOB_SEARCH.runStuckMinutes, PREPARATION.stuckAfterMinutes);
    queuedScheduled = await store.queueScheduled(JOB_SEARCH.scheduledRefreshHours, JOB_SEARCH.scheduledBatch);
  } catch {
    housekeepingFailed = true;
  }
  const claimed = await store.claim(JOB_SEARCH.runsPerCall);
  const runs: RunOutcome[] = [];
  for (const run of claimed) runs.push(await processSearchRun(run, deps));
  return { queuedScheduled, runs, housekeepingFailed };
}
