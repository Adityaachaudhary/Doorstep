// GENERATED from src/lib/jobs-sources/types.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { ExperienceLevel, JobType, WorkMode } from "./domain.mts";

export type SourceKind = "api" | "ats_public" | "scraper";

export interface NormalizedJob {
  source: string; // adapter id, for example "greenhouse"
  sourceKind: SourceKind;
  sourceJobId: string;
  title: string;
  companyName: string;
  companyDomain?: string;
  location?: string;
  /** ISO 3166-1 alpha-2 code when the source gives one. */
  country?: string;
  workMode?: WorkMode;
  jobType?: JobType;
  experienceLevel?: ExperienceLevel;
  description: string; // plain text (sanitized)
  applyUrl: string;
  postedAt?: Date;
  raw: unknown;
}

export interface JobSearchQuery {
  keywords: string[];
  locations: string[];
  workModes?: WorkMode[];
  jobTypes?: JobType[];
  postedWithinDays?: number;
}

export interface JobPage {
  jobs: NormalizedJob[];
  nextCursor?: string;
  /** Requests in this page that failed and were skipped (for example a removed company board). */
  errors?: number;
  /** Short reasons for those failures, such as "board stripe: http_404". Never response bodies. */
  errorSummary?: string[];
  /**
   * Set by crawl sources when this page finished reading one company board without errors: the board
   * token, which the job's `raw.board` also holds. The sync then marks that board's jobs it did not see
   * in this sweep as inactive (task T13). Left out when the board failed, so no job is wrongly retired.
   */
  completedScope?: string;
}

export interface JobSource {
  id: string;
  kind: SourceKind;
  /** Query-based sources (aggregator APIs): used by per-user searches. */
  search?(query: JobSearchQuery, cursor?: string): Promise<JobPage>;
  /** Crawlable sources (public ATS boards): used by the scheduled global sync. */
  crawl?(params: { cursor?: string; since?: Date }): Promise<JobPage>;
}
