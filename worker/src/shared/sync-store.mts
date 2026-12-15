// GENERATED from src/lib/jobs-sources/sync-store.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { HashedJob } from "./dedupe.mts";
import type { PageRecord, SyncClaim, SyncStore, UpsertCounts } from "./sync.mts";

/**
 * SyncStore backed by the database functions of migration 0014 (task T13). Runtime-neutral: it needs only
 * an object with supabase-js's `rpc` method, called with the service role key. Errors carry the Postgres
 * error code only; database messages can quote row values and are never passed on.
 */

export interface RpcError {
  code?: string;
  message?: string;
}

export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: RpcError | null }>;
}

export class SyncStoreError extends Error {
  readonly fn: string;
  readonly code: string;
  constructor(fn: string, code: string) {
    super(`${fn} failed (${code})`);
    this.name = "SyncStoreError";
    this.fn = fn;
    this.code = code;
  }
}

export interface SyncStoreSettings {
  sweepIntervalMinutes: number;
  lockMinutes: number;
}

/** The row shape `upsert_jobs` reads. */
export function toJobRow(job: HashedJob) {
  return {
    source: job.source,
    source_kind: job.sourceKind,
    source_job_id: job.sourceJobId,
    company_name: job.companyName,
    company_domain: job.companyDomain ?? null,
    title: job.title,
    location: job.location ?? null,
    country: job.country ?? null,
    work_mode: job.workMode ?? null,
    job_type: job.jobType ?? null,
    experience_level: job.experienceLevel ?? null,
    description: job.description,
    apply_url: job.applyUrl,
    posted_at: job.postedAt ? job.postedAt.toISOString() : null,
    dedupe_hash: job.dedupeHash,
    raw: job.raw ?? null,
  };
}

function count(value: unknown, key: string): number {
  const n = value && typeof value === "object" ? Number((value as Record<string, unknown>)[key]) : NaN;
  return Number.isFinite(n) ? n : 0;
}

export function createSupabaseSyncStore(client: RpcClient, settings: SyncStoreSettings): SyncStore {
  async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new SyncStoreError(fn, error.code ?? "unknown");
    return data;
  }

  return {
    async claim(source): Promise<SyncClaim | null> {
      const data = await call("claim_sync_source", {
        p_source: source,
        p_interval_minutes: settings.sweepIntervalMinutes,
        p_lock_minutes: settings.lockMinutes,
      });
      const row = Array.isArray(data) ? data[0] : null;
      if (!row || typeof row !== "object") return null;
      const cursor = (row as { cursor?: unknown }).cursor;
      return { cursor: typeof cursor === "string" ? cursor : null };
    },

    async upsertJobs(jobs): Promise<UpsertCounts> {
      if (!jobs.length) return { inserted: 0, updated: 0, skipped: 0 };
      const data = await call("upsert_jobs", { p_jobs: jobs.map(toJobRow) });
      return {
        inserted: count(data, "inserted"),
        updated: count(data, "updated"),
        skipped: count(data, "skipped"),
      };
    },

    async recordPage(page: PageRecord) {
      const data = await call("record_sync_page", {
        p_source: page.source,
        p_cursor: page.nextCursor,
        p_done: page.done,
        p_fetched: page.fetched,
        p_inserted: page.inserted,
        p_updated: page.updated,
        p_errors: page.errors,
        p_error_summary: page.errorSummary,
        p_completed_scope: page.completedScope,
      });
      return { deactivated: Number(data) || 0 };
    },

    async expireStale(days) {
      const data = await call("expire_stale_jobs", { p_days: days });
      return Number(data) || 0;
    },
  };
}
