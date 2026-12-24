// GENERATED from src/lib/matching/search-store.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { SyncStoreError, toJobRow, type RpcClient } from "./sync-store.ts";
import type { ScorableLead, SignalKind } from "./leads-score.ts";
import type { CandidateJob, ClaimedRun, SearchRunStore } from "./run-search.ts";

/**
 * SearchRunStore backed by the database functions of migrations 0008, 0015 and 0029 (tasks T14, T37). Runtime-neutral:
 * it needs only supabase-js's `rpc`, called with the service role key. Errors carry the Postgres code only.
 */

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

function toCandidate(row: Record<string, unknown>): CandidateJob | null {
  const id = str(row.id);
  const title = str(row.title);
  if (!id || !title) return null;
  const posted = str(row.posted_at);
  const postedAt = posted ? new Date(posted) : null;
  return {
    id,
    title,
    description: str(row.description) ?? "",
    location: str(row.location),
    workMode: str(row.work_mode),
    jobType: str(row.job_type),
    experienceLevel: str(row.experience_level),
    postedAt: postedAt && !Number.isNaN(postedAt.getTime()) ? postedAt : null,
  };
}

const SIGNAL_KINDS = new Set<SignalKind>(["funding", "yc_batch", "hiring_post", "launch", "news"]);

function toLead(row: Record<string, unknown>): ScorableLead | null {
  const id = str(row.id);
  const kind = str(row.signal_kind) as SignalKind | null;
  const date = str(row.signal_date);
  if (!id || !kind || !SIGNAL_KINDS.has(kind) || !date) return null;
  return {
    id,
    company: str(row.company) ?? "",
    description: str(row.description) ?? "",
    location: str(row.location),
    tags: Array.isArray(row.tags) ? row.tags.filter((t): t is string => typeof t === "string") : [],
    signalKind: kind,
    signalDate: date.slice(0, 10),
    validContacts: Number(row.valid_contacts) || 0,
    minLoad: Number(row.min_load) || 0,
  };
}

export function createSupabaseSearchStore(client: RpcClient): SearchRunStore {
  async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new SyncStoreError(fn, error.code ?? "unknown");
    return data;
  }
  const rows = (data: unknown) =>
    (Array.isArray(data) ? data : []).filter(
      (r): r is Record<string, unknown> => !!r && typeof r === "object",
    );

  return {
    getInput: (userId) => call("get_search_input", { p_user_id: userId }),
    async setStage(runId, stage) {
      await call("set_search_run_stage", { p_run_id: runId, p_stage: stage });
    },
    async isQueryFresh(source, queryHash, hours) {
      return (
        (await call("query_cache_fresh", { p_source: source, p_query_hash: queryHash, p_hours: hours })) ===
        true
      );
    },
    async recordQuery(source, queryHash, jobCount) {
      await call("record_query_cache", { p_source: source, p_query_hash: queryHash, p_job_count: jobCount });
    },
    async upsertJobs(jobs) {
      if (!jobs.length) return { inserted: 0, updated: 0, skipped: 0 };
      const data = (await call("upsert_jobs", { p_jobs: jobs.map(toJobRow) })) as Record<
        string,
        unknown
      > | null;
      const n = (k: string) => Number(data?.[k]) || 0;
      return { inserted: n("inserted"), updated: n("updated"), skipped: n("skipped") };
    },
    async candidates(terms, limit, maxAgeDays) {
      const data = await call("search_candidate_jobs", {
        p_terms: terms,
        p_limit: limit,
        p_max_age_days: maxAgeDays,
      });
      return rows(data)
        .map(toCandidate)
        .filter((c): c is CandidateJob => c !== null);
    },
    async targetCompanyJobs(userId, limit, maxAgeDays) {
      const data = await call("target_company_jobs", {
        p_user_id: userId,
        p_limit: limit,
        p_max_age_days: maxAgeDays,
      });
      return rows(data)
        .map(toCandidate)
        .filter((c): c is CandidateJob => c !== null);
    },
    async saveMatches(userId, matches) {
      const data = await call("save_job_matches", {
        p_user_id: userId,
        p_matches: matches.map((m) => ({ job_id: m.jobId, score: m.score })),
      });
      return Number(data) || 0;
    },
    async leadCandidates(maxAgeDays, limit) {
      return rows(await call("lead_candidates", { p_max_age_days: maxAgeDays, p_limit: limit }))
        .map(toLead)
        .filter((l): l is ScorableLead => l !== null);
    },
    async saveLeadMatches(userId, matches) {
      const data = await call("save_lead_matches", {
        p_user_id: userId,
        p_matches: matches.map((m) => ({ lead_id: m.leadId, score: m.score, reasons: m.reasons })),
      });
      return Number(data) || 0;
    },
    async finish(runId, result) {
      await call("finish_job_search_run", {
        p_run_id: runId,
        p_status: result.status,
        p_jobs_found: result.jobsFound,
        p_matches_created: result.matchesCreated,
        p_query: result.query,
        p_error_code: result.errorCode,
      });
    },
    async recoverStuck(searchMinutes, prepareMinutes) {
      await call("recover_stuck_work", {
        p_search_minutes: searchMinutes,
        p_prepare_minutes: prepareMinutes,
      });
    },
    async queueScheduled(everyHours, limit) {
      return (
        Number(await call("queue_scheduled_searches", { p_every_hours: everyHours, p_limit: limit })) || 0
      );
    },
    async claim(limit) {
      return rows(await call("claim_queued_search_runs", { p_limit: limit }))
        .map((r): ClaimedRun | null => {
          const id = str(r.id);
          const userId = str(r.user_id);
          return id && userId ? { id, userId } : null;
        })
        .filter((r): r is ClaimedRun => r !== null);
    },
  };
}
