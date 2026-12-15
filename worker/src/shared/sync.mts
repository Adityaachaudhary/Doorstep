// GENERATED from src/lib/jobs-sources/sync.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { JOB_SYNC } from "./constants.mts";
import { dedupeJobs, type HashedJob } from "./dedupe.mts";
import { failureReason } from "./http.mts";
import type { JobPage, JobSource } from "./types.mts";

/**
 * Global job sync (task T13, Architecture.md 5.3 and 9). Runtime-neutral: the `sync-jobs` Edge Function
 * runs it with a Supabase-backed store (sync-store.ts); tests run it with an in-memory one.
 *
 * Each call reads ONE page from every crawl source that is due, so a call stays within the Edge Function
 * CPU limit; the source's place (cursor) is kept in the database between calls. A pass over all of a
 * source's boards is a sweep, logged as one `job_sync_runs` row. Every source runs inside its own
 * try/catch, so one failing source (or board) never stops the others. Upserts are keyed by
 * (source, source_job_id) and dedupe_hash, so running the same page twice changes nothing.
 */

export interface SyncClaim {
  /** Where this source's sweep continues; null at the start of a sweep. */
  cursor: string | null;
}

export interface UpsertCounts {
  inserted: number;
  updated: number;
  /** Rows the database refused (for example a better copy of the same job from another source). */
  skipped: number;
}

export interface PageRecord {
  source: string;
  nextCursor: string | null;
  /** The sweep is over: the run is closed and the next one starts after the sweep interval. */
  done: boolean;
  fetched: number;
  inserted: number;
  updated: number;
  errors: number;
  errorSummary: string | null;
  /** Board read completely: its jobs not seen in this sweep become inactive. */
  completedScope: string | null;
}

export interface SyncStore {
  /** Locks the source for this call. Null when another call holds it or the next sweep is not due. */
  claim(source: string): Promise<SyncClaim | null>;
  upsertJobs(jobs: HashedJob[]): Promise<UpsertCounts>;
  /** Adds the page to the sweep's run row, moves the cursor and releases the lock. */
  recordPage(page: PageRecord): Promise<{ deactivated: number }>;
  /** Marks jobs no source has returned for `days` as inactive. Returns how many. */
  expireStale(days: number): Promise<number>;
}

export interface SourceOutcome {
  source: string;
  status: "synced" | "not_due" | "failed";
  fetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  deactivated: number;
  errors: number;
  sweepDone: boolean;
  /** Short reasons only (board token and an error code), never response bodies or database messages. */
  errorSummary: string[];
}

export interface SyncSummary {
  sources: SourceOutcome[];
  expired: number;
  expireFailed: boolean;
}

export interface RunSyncOptions {
  sources: JobSource[];
  store: SyncStore;
  batchSize?: number;
  staleAfterDays?: number;
  /** Default true. The scraper worker (T29) turns it off: `sync-jobs` already expires stale jobs. */
  expireStale?: boolean;
}

/** A short, safe reason for an unexpected error: an HTTP/timeout code or a Postgres error code. */
export function syncErrorReason(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as { code: unknown }).code);
    if (/^[A-Z0-9_]{1,12}$/i.test(code)) return `db_${code}`;
  }
  const reason = failureReason(error);
  return reason === "network" ? "unexpected" : reason;
}

function emptyOutcome(source: string, status: SourceOutcome["status"]): SourceOutcome {
  return {
    source,
    status,
    fetched: 0,
    inserted: 0,
    updated: 0,
    skipped: 0,
    deactivated: 0,
    errors: 0,
    sweepDone: false,
    errorSummary: [],
  };
}

async function syncOne(source: JobSource, opts: Required<Omit<RunSyncOptions, "sources" | "expireStale">>) {
  const { store, batchSize } = opts;
  const out = emptyOutcome(source.id, "synced");

  let claim: SyncClaim | null;
  try {
    claim = await store.claim(source.id);
  } catch (error) {
    return {
      ...out,
      status: "failed" as const,
      errors: 1,
      errorSummary: [`claim: ${syncErrorReason(error)}`],
    };
  }
  if (!claim) return { ...out, status: "not_due" as const };

  let page: JobPage | null = null;
  try {
    page = await source.crawl!({ cursor: claim.cursor ?? undefined });
  } catch (error) {
    out.errors += 1;
    out.errorSummary.push(`crawl: ${syncErrorReason(error)}`);
  }

  let saved = false;
  if (page) {
    out.fetched = page.jobs.length;
    out.errors += page.errors ?? 0;
    out.errorSummary.push(...(page.errorSummary ?? []));
    try {
      const jobs = await dedupeJobs(page.jobs);
      for (let i = 0; i < jobs.length; i += batchSize) {
        const counts = await store.upsertJobs(jobs.slice(i, i + batchSize));
        out.inserted += counts.inserted;
        out.updated += counts.updated;
        out.skipped += counts.skipped;
      }
      saved = true;
    } catch (error) {
      out.errors += 1;
      out.errorSummary.push(`save: ${syncErrorReason(error)}`);
    }
  }

  // A crawl that threw keeps its cursor (retried next call); a page that failed to save still moves on,
  // so one bad board cannot hold up the sweep. Only a fully saved board retires its missing jobs.
  const nextCursor = page ? (page.nextCursor ?? null) : claim.cursor;
  out.sweepDone = page !== null && !page.nextCursor;
  try {
    const { deactivated } = await store.recordPage({
      source: source.id,
      nextCursor,
      done: out.sweepDone,
      fetched: out.fetched,
      inserted: out.inserted,
      updated: out.updated,
      errors: out.errors,
      errorSummary: out.errorSummary.length ? out.errorSummary.join("; ") : null,
      completedScope: saved ? (page?.completedScope ?? null) : null,
    });
    out.deactivated = deactivated;
  } catch (error) {
    out.status = "failed";
    out.errors += 1;
    out.errorSummary.push(`record: ${syncErrorReason(error)}`);
  }
  return out;
}

export async function runSync(options: RunSyncOptions): Promise<SyncSummary> {
  const opts = {
    store: options.store,
    batchSize: options.batchSize ?? JOB_SYNC.upsertBatchSize,
    staleAfterDays: options.staleAfterDays ?? JOB_SYNC.staleAfterDays,
  };
  const sources: SourceOutcome[] = [];
  for (const source of options.sources) {
    if (!source.crawl) continue; // search-only sources are used by per-user searches (T14)
    try {
      sources.push(await syncOne(source, opts));
    } catch (error) {
      sources.push({
        ...emptyOutcome(source.id, "failed"),
        errors: 1,
        errorSummary: [syncErrorReason(error)],
      });
    }
  }

  let expired = 0;
  let expireFailed = false;
  if (options.expireStale !== false) {
    try {
      expired = await opts.store.expireStale(opts.staleAfterDays);
    } catch {
      expireFailed = true;
    }
  }
  return { sources, expired, expireFailed };
}
