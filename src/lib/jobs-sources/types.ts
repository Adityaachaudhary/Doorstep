import type { ExperienceLevel, JobType, WorkMode } from "@/types/domain";

export type SourceKind = "api" | "ats_public" | "scraper";

export interface NormalizedJob {
  source: string; // adapter id, for example "greenhouse"
  sourceKind: SourceKind;
  sourceJobId: string;
  title: string;
  companyName: string;
  companyDomain?: string;
  location?: string;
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
}

export interface JobSource {
  id: string;
  kind: SourceKind;
  /** Query-based sources (aggregator APIs): used by per-user searches. */
  search?(query: JobSearchQuery, cursor?: string): Promise<JobPage>;
  /** Crawlable sources (public ATS boards): used by the scheduled global sync. */
  crawl?(params: { cursor?: string; since?: Date }): Promise<JobPage>;
}
