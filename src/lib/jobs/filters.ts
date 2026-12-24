import {
  EXPERIENCE_LEVELS,
  JOB_TYPES,
  WORK_MODES,
  type ExperienceLevel,
  type JobType,
  type WorkMode,
} from "@/types/domain";

export type Category = "all" | "outreach" | "direct_apply" | "pending";
/** active = everything except hidden; acted = jobs with an outreach message or an application. */
export type StatusFilter = "active" | "new" | "saved" | "hidden" | "acted";
export type PostedWithin = "any" | "1" | "3" | "7" | "30";
export type SortOrder = "relevance" | "newest";

export interface JobFilters {
  q: string;
  category: Category;
  locations: string[];
  workModes: WorkMode[];
  jobTypes: JobType[];
  experience: ExperienceLevel[];
  posted: PostedWithin;
  company: string;
  status: StatusFilter;
  sort: SortOrder;
  /** Only companies in public visa sponsorship records (T43). */
  sponsor: boolean;
}

type RawParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));
const many = (v: string | string[] | undefined): string[] =>
  (Array.isArray(v) ? v : (v ?? "").split(","))
    .flatMap((s) => s.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
const pick = <T extends string>(values: string[], allowed: readonly T[]): T[] => [
  ...new Set(values.filter((v): v is T => (allowed as readonly string[]).includes(v))),
];

/** Parse and validate the jobs feed query string. Unknown values fall back to defaults. */
export function parseJobFilters(params: RawParams): JobFilters {
  const category = first(params.category);
  const posted = first(params.posted);
  const status = first(params.status);
  const sort = first(params.sort);

  return {
    q: first(params.q).trim().slice(0, 120),
    category: (["outreach", "direct_apply", "pending"] as const).find((c) => c === category) ?? "all",
    locations: [...new Set(many(params.location).map((l) => l.slice(0, 60)))].slice(0, 10),
    workModes: pick(many(params.workMode), WORK_MODES),
    jobTypes: pick(many(params.jobType), JOB_TYPES),
    experience: pick(many(params.experience), EXPERIENCE_LEVELS),
    posted: (["1", "3", "7", "30"] as const).find((p) => p === posted) ?? "any",
    company: first(params.company).trim().slice(0, 80),
    status: (["new", "saved", "hidden", "acted"] as const).find((s) => s === status) ?? "active",
    sort: sort === "newest" ? "newest" : "relevance",
    sponsor: first(params.sponsor) === "1",
  };
}

/** Serialize filters back to a query string (omitting defaults) so views are shareable. */
export function filtersToSearchParams(filters: Partial<JobFilters>): URLSearchParams {
  const sp = new URLSearchParams();
  if (filters.q) sp.set("q", filters.q);
  if (filters.category && filters.category !== "all") sp.set("category", filters.category);
  if (filters.locations?.length) sp.set("location", filters.locations.join(","));
  if (filters.workModes?.length) sp.set("workMode", filters.workModes.join(","));
  if (filters.jobTypes?.length) sp.set("jobType", filters.jobTypes.join(","));
  if (filters.experience?.length) sp.set("experience", filters.experience.join(","));
  if (filters.posted && filters.posted !== "any") sp.set("posted", filters.posted);
  if (filters.company) sp.set("company", filters.company);
  if (filters.status && filters.status !== "active") sp.set("status", filters.status);
  if (filters.sort && filters.sort !== "relevance") sp.set("sort", filters.sort);
  if (filters.sponsor) sp.set("sponsor", "1");
  return sp;
}

/** True when anything narrows the feed besides the category tab. */
export function hasActiveFilters(filters: JobFilters): boolean {
  return Boolean(
    filters.q ||
    filters.locations.length ||
    filters.workModes.length ||
    filters.jobTypes.length ||
    filters.experience.length ||
    filters.posted !== "any" ||
    filters.company ||
    filters.sponsor ||
    filters.status !== "active",
  );
}

/** The `p_filters` argument of the `job_feed` database function (migration 0017). */
export function toFeedQuery(filters: JobFilters) {
  return {
    q: filters.q || null,
    category: filters.category === "all" ? null : filters.category,
    locations: filters.locations,
    work_modes: filters.workModes,
    job_types: filters.jobTypes,
    experience: filters.experience,
    posted_days: filters.posted === "any" ? null : Number(filters.posted),
    company: filters.company || null,
    status: filters.status,
    sort: filters.sort,
    sponsor: filters.sponsor,
  };
}
