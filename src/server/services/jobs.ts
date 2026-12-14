import { JOB_SEARCH } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { decodeCursor, encodeCursor, type FeedCursor } from "@/lib/jobs/cursor";
import { toFeedQuery, type JobFilters } from "@/lib/jobs/filters";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import type { ExperienceLevel, JobRoute, JobType, MatchState, WorkMode } from "@/types/domain";

export interface FeedItem {
  job_id: string;
  score: number;
  state: MatchState;
  title: string;
  company_name: string;
  location: string | null;
  work_mode: WorkMode | null;
  job_type: JobType | null;
  experience_level: ExperienceLevel | null;
  route: JobRoute;
  posted_at: string | null;
  /** Source adapter id; Adzuna jobs must credit Adzuna (its licence terms). */
  source: string;
}

export type FeedCounts = Record<"all" | "outreach" | "direct_apply" | "pending", number>;

export interface FeedPage {
  items: FeedItem[];
  /** Opaque cursor for "Show more"; null on the last page. */
  next: string | null;
}

export interface FeedResult extends FeedPage {
  /** Tab counts within the current filters (all but the category). */
  counts: FeedCounts;
}

interface FeedRpc {
  items: FeedItem[] | null;
  next: FeedCursor | null;
  counts: FeedCounts | null;
}

async function callFeed(filters: JobFilters, after: FeedCursor | null): Promise<FeedRpc> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("job_feed", {
    p_filters: toFeedQuery(filters),
    p_after: after,
    p_limit: JOB_SEARCH.pageSize,
  });
  if (error) {
    logger.error("jobs.feed_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your jobs could not be loaded. Try again in a moment.");
  }
  return (data ?? { items: [], next: null, counts: null }) as FeedRpc;
}

const EMPTY_COUNTS: FeedCounts = { all: 0, outreach: 0, direct_apply: 0, pending: 0 };

/**
 * First page of the user's feed with the tab counts (task T16). One database call (`job_feed`, migration
 * 0017) runs as the user, so RLS applies; keyset pagination keeps every page as fast as the first.
 */
export async function getJobFeed(filters: JobFilters): Promise<FeedResult> {
  const data = await callFeed(filters, null);
  return {
    items: data.items ?? [],
    next: data.next ? encodeCursor(data.next) : null,
    counts: { ...EMPTY_COUNTS, ...data.counts },
  };
}

/** The page after `cursor`. A cursor this app did not make is refused rather than restarting the list. */
export async function getMoreJobs(filters: JobFilters, cursor: string): Promise<FeedPage> {
  const after = decodeCursor(cursor);
  if (!after) throw new AppError("VALIDATION", "Those jobs could not be loaded. Reload the page.");
  const data = await callFeed(filters, after);
  return { items: data.items ?? [], next: data.next ? encodeCursor(data.next) : null };
}

export interface JobDetail {
  id: string;
  title: string;
  company_name: string;
  location: string | null;
  work_mode: WorkMode | null;
  job_type: JobType | null;
  experience_level: ExperienceLevel | null;
  description: string;
  apply_url: string;
  posted_at: string | null;
  route: JobRoute;
  company_id: string | null;
  match: { score: number; state: MatchState } | null;
  contact: { full_name: string | null; title: string | null; email_status: string } | null;
  outreachId: string | null;
  applicationId: string | null;
}

export async function getJobDetail(jobId: string): Promise<JobDetail | null> {
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("*").eq("id", jobId).maybeSingle();
  if (!job) return null;

  const [match, contact, outreach, application] = await Promise.all([
    supabase.from("job_matches").select("score,state").eq("job_id", jobId).maybeSingle(),
    job.company_id
      ? supabase
          .from("contacts")
          .select("full_name,title,email_status")
          .eq("company_id", job.company_id)
          .eq("email_status", "valid")
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("outreach_messages").select("id").eq("job_id", jobId).limit(1).maybeSingle(),
    supabase.from("direct_applications").select("id").eq("job_id", jobId).limit(1).maybeSingle(),
  ]);

  return {
    ...(job as Omit<JobDetail, "match" | "contact" | "outreachId" | "applicationId">),
    match: (match.data as JobDetail["match"]) ?? null,
    contact: (contact.data as JobDetail["contact"]) ?? null,
    outreachId: (outreach.data as { id: string } | null)?.id ?? null,
    applicationId: (application.data as { id: string } | null)?.id ?? null,
  };
}

export interface ListItem {
  id: string;
  status: string;
  created_at: string;
  job_id: string;
  title: string;
  company: string;
}

type JoinedJob = { title: string; company_name: string } | { title: string; company_name: string }[] | null;

function shapeList(rows: unknown): ListItem[] {
  return (
    (rows ?? []) as Array<{ id: string; status: string; created_at: string; job_id: string; job: JoinedJob }>
  ).map((r) => {
    const j = Array.isArray(r.job) ? r.job[0] : r.job;
    return {
      id: r.id,
      status: r.status,
      created_at: r.created_at,
      job_id: r.job_id,
      title: j?.title ?? "Job",
      company: j?.company_name ?? "",
    };
  });
}

export async function listApplications(): Promise<ListItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("direct_applications")
    .select("id,status,created_at,job_id,job:jobs(title,company_name)")
    .order("created_at", { ascending: false })
    .limit(100);
  return shapeList(data);
}

export async function listOutreach(): Promise<ListItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("outreach_messages")
    .select("id,status,created_at,job_id,job:jobs(title,company_name)")
    .order("created_at", { ascending: false })
    .limit(100);
  return shapeList(data);
}
