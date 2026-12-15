import type { PoliteFetcher } from "../fetcher.mts";
import type { JobPage } from "../shared/types.mts";

/**
 * One public job site (T30). An adapter reads only through the fetcher it is given, returns one page of
 * NormalizedJob per call and a cursor for the next page. The runner forces `source`, `sourceKind`, the
 * link check and the field limits, so an adapter cannot store more than NormalizedJob allows.
 */
export interface ScraperAdapter {
  /** Lowercase letters, digits and dashes; also the `jobs.source` value. */
  id: string;
  /** Exact host names this adapter may read, for example ["jobs.example.com"]. */
  hosts: readonly string[];
  /** Pause between requests to one host; never below SCRAPER.minDelayMs. */
  delayMs?: number;
  crawl(ctx: { fetcher: PoliteFetcher; cursor?: string }): Promise<JobPage>;
}
