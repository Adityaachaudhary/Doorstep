import { JOB_SEARCH } from "@/config/constants";
import {
  EXPERIENCE_LEVELS,
  JOB_TYPES,
  WORK_MODES,
  type ExperienceLevel,
  type JobType,
  type WorkMode,
} from "@/types/domain";

export type Category = "all" | "outreach" | "direct_apply" | "pending";
export type StatusFilter = "active" | "new" | "saved" | "hidden";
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
  page: number;
}

type RawParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));
const many = (v: string | string[] | undefined): string[] =>
  (Array.isArray(v) ? v : (v ?? "").split(",")).map((s) => s.trim()).filter(Boolean);
const pick = <T extends string>(values: string[], allowed: readonly T[]): T[] =>
  values.filter((v): v is T => (allowed as readonly string[]).includes(v));

/** Parse and validate the jobs feed query string. Unknown values fall back to defaults. */
export function parseJobFilters(params: RawParams): JobFilters {
  const category = first(params.category);
  const posted = first(params.posted);
  const status = first(params.status);
  const sort = first(params.sort);
  const page = Number.parseInt(first(params.page), 10);

  return {
    q: first(params.q).trim().slice(0, 120),
    category: (["outreach", "direct_apply", "pending"] as const).find((c) => c === category) ?? "all",
    locations: many(params.location).slice(0, 10),
    workModes: pick(many(params.workMode), WORK_MODES),
    jobTypes: pick(many(params.jobType), JOB_TYPES),
    experience: pick(many(params.experience), EXPERIENCE_LEVELS),
    posted: (["1", "3", "7", "30"] as const).find((p) => p === posted) ?? "any",
    company: first(params.company).trim().slice(0, 80),
    status: (["new", "saved", "hidden"] as const).find((s) => s === status) ?? "active",
    sort: sort === "newest" ? "newest" : "relevance",
    page: Number.isFinite(page) && page > 0 ? Math.min(page, 200) : 1,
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
  if (filters.page && filters.page > 1) sp.set("page", String(filters.page));
  return sp;
}

export function postedSince(posted: PostedWithin, now: Date = new Date()): Date | null {
  if (posted === "any") return null;
  return new Date(now.getTime() - Number(posted) * 86_400_000);
}

export function pageRange(page: number): { from: number; to: number } {
  const from = (page - 1) * JOB_SEARCH.pageSize;
  return { from, to: from + JOB_SEARCH.pageSize - 1 };
}

/** Characters with special meaning in PostgREST filter strings and LIKE patterns. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_,()]/g, (c) => `\\${c}`);
}
