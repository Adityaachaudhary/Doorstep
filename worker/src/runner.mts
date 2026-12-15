import type { ScraperAdapter } from "./adapters/types.mts";
import { BlockedError, RefusedError, type PoliteFetcher } from "./fetcher.mts";
import { JOB_SOURCES, SCRAPER } from "./shared/constants.mts";
import { failureReason } from "./shared/http.mts";
import { cleanDescription } from "./shared/normalize.mts";
import { runSync, type SourceOutcome, type SyncStore } from "./shared/sync.mts";
import type { JobPage, JobSource, NormalizedJob } from "./shared/types.mts";

/**
 * Runs approved adapters through the SAME sync path as `sync-jobs` (runSync: dedupe, then upsert_jobs keyed
 * by source and dedupe hash), so a scraped copy never replaces an ATS or API copy of the same job. Each call
 * of runSync reads one page; the worker repeats it until the sweep ends or the page cap is reached.
 *
 * A block ends the sweep early with an error row in job_sync_runs ("blocked: http_403"), so ops-alerts
 * reports it and the source is not read again until the next sweep interval (a day). Nothing is retried.
 */

export interface SourceRunResult {
  source: string;
  status: "done" | "paused" | "not_due" | "blocked" | "failed";
  pages: number;
  fetched: number;
  inserted: number;
  updated: number;
  errors: number;
  /** Short codes only. */
  reasons: string[];
}

export interface RunScrapersOptions {
  adapters: readonly ScraperAdapter[];
  /** A store per adapter, so the claim can use the scraper sweep interval. */
  storeFor: (adapter: ScraperAdapter) => SyncStore;
  fetcherFor: (adapter: ScraperAdapter) => PoliteFetcher;
  maxPagesPerSource?: number;
}

function cut(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function onDeclaredHost(link: unknown, hosts: readonly string[]): string | null {
  if (typeof link !== "string") return null;
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return hosts.includes(url.hostname.toLowerCase()) ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Keeps only NormalizedJob fields with safe values; drops jobs without a title, company, id or valid link. */
export function sanitizeJob(adapter: ScraperAdapter, job: NormalizedJob): NormalizedJob | null {
  const applyUrl = onDeclaredHost(job.applyUrl, adapter.hosts);
  const title = cut(job.title, SCRAPER.maxTitleChars);
  const companyName = cut(job.companyName, SCRAPER.maxCompanyChars);
  const sourceJobId = cut(job.sourceJobId, 200);
  if (!applyUrl || !title || !companyName || !sourceJobId) return null;
  const board = (job.raw as { board?: unknown } | null)?.board;
  return {
    source: adapter.id,
    sourceKind: "scraper",
    sourceJobId,
    title,
    companyName,
    companyDomain: cut(job.companyDomain, 200) || undefined,
    location: cut(job.location, SCRAPER.maxLocationChars) || undefined,
    country: /^[A-Z]{2}$/.test(job.country ?? "") ? job.country : undefined,
    workMode: job.workMode,
    jobType: job.jobType,
    experienceLevel: job.experienceLevel,
    description: cleanDescription(
      typeof job.description === "string" ? job.description : "",
      JOB_SOURCES.maxDescriptionChars,
    ),
    applyUrl,
    postedAt:
      job.postedAt instanceof Date && !Number.isNaN(job.postedAt.getTime()) ? job.postedAt : undefined,
    // Only the board token (used to retire jobs a fully read board no longer lists); no page content.
    raw: typeof board === "string" ? { board: board.slice(0, 200) } : null,
  };
}

export function sanitizePage(adapter: ScraperAdapter, page: JobPage): JobPage {
  const jobs = (page.jobs ?? [])
    .map((job) => sanitizeJob(adapter, job))
    .filter((j): j is NormalizedJob => j !== null);
  const dropped = (page.jobs ?? []).length - jobs.length;
  return {
    jobs,
    nextCursor: typeof page.nextCursor === "string" && page.nextCursor ? page.nextCursor : undefined,
    errors: (page.errors ?? 0) + (dropped > 0 ? 1 : 0),
    errorSummary: [...(page.errorSummary ?? []), ...(dropped > 0 ? [`dropped ${dropped} invalid jobs`] : [])],
    completedScope: typeof page.completedScope === "string" ? page.completedScope : undefined,
  };
}

interface RunState {
  blocked: string | null;
  /** A page failed for another reason; the cursor is kept and the next run tries that page again. */
  failed: string | null;
}

function asSource(adapter: ScraperAdapter, fetcher: PoliteFetcher, state: RunState): JobSource {
  return {
    id: adapter.id,
    kind: "scraper",
    async crawl({ cursor }) {
      try {
        return sanitizePage(adapter, await adapter.crawl({ fetcher, cursor }));
      } catch (error) {
        if (
          error instanceof BlockedError ||
          (error instanceof RefusedError && error.reason === "robots_txt")
        ) {
          state.blocked = error instanceof BlockedError ? error.reason : "robots_txt";
          // No next cursor: the sweep ends now and waits the full interval. No board is marked complete.
          return { jobs: [], errors: 1, errorSummary: [`blocked: ${state.blocked}`] };
        }
        state.failed = error instanceof RefusedError ? `refused_${error.reason}` : failureReason(error);
        throw error;
      }
    },
  };
}

function addOutcome(result: SourceRunResult, outcome: SourceOutcome) {
  result.fetched += outcome.fetched;
  result.inserted += outcome.inserted;
  result.updated += outcome.updated;
  result.errors += outcome.errors;
  for (const reason of outcome.errorSummary) if (result.reasons.length < 10) result.reasons.push(reason);
}

export async function runScrapers(options: RunScrapersOptions): Promise<SourceRunResult[]> {
  const maxPages = options.maxPagesPerSource ?? SCRAPER.maxPagesPerRun;
  const results: SourceRunResult[] = [];
  for (const adapter of options.adapters) {
    const result: SourceRunResult = {
      source: adapter.id,
      status: "paused",
      pages: 0,
      fetched: 0,
      inserted: 0,
      updated: 0,
      errors: 0,
      reasons: [],
    };
    try {
      const state: RunState = { blocked: null, failed: null };
      const source = asSource(adapter, options.fetcherFor(adapter), state);
      const store = options.storeFor(adapter);
      while (result.pages < maxPages) {
        const summary = await runSync({ sources: [source], store, expireStale: false });
        const outcome = summary.sources[0];
        if (!outcome || outcome.status === "not_due") {
          if (result.pages === 0) result.status = "not_due";
          break;
        }
        result.pages += 1;
        addOutcome(result, outcome);
        if (state.blocked) {
          result.status = "blocked";
          break;
        }
        if (state.failed) {
          result.status = "failed";
          result.reasons.push(state.failed);
          break;
        }
        if (outcome.status === "failed") {
          result.status = "failed";
          break;
        }
        if (outcome.sweepDone) {
          result.status = "done";
          break;
        }
      }
    } catch (error) {
      result.status = "failed";
      result.errors += 1;
      result.reasons.push(failureReason(error));
    }
    results.push(result);
  }
  return results;
}
