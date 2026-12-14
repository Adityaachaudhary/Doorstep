import { JOB_SEARCH } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { decodeCursor, encodeCursor, type FeedCursor } from "@/lib/jobs/cursor";
import { actionMetric, matchReasons, type DetailContact, type DetailUsage } from "@/lib/jobs/detail";
import { toFeedQuery, type JobFilters } from "@/lib/jobs/filters";
import { logger } from "@/lib/logger";
import { selectContact } from "@/lib/contacts/select";
import { createClient } from "@/lib/supabase/server";
import { getUsage } from "@/server/services/usage";
import type { EmailStatus, ExperienceLevel, JobRoute, JobType, MatchState, WorkMode } from "@/types/domain";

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
  source: string;
  is_active: boolean;
  match: { score: number; state: MatchState } | null;
  /** Why the job fits, from the deterministic scoring (no AI). */
  reasons: string[];
  /** The contact an email would go to (same pick as drafting); never includes the address. */
  contact: DetailContact | null;
  outreachId: string | null;
  applicationId: string | null;
  /** Plan usage for the action this job offers; null when it offers none. */
  usage: DetailUsage | null;
}

const JOB_COLUMNS =
  "id,title,company_name,company_id,location,work_mode,job_type,experience_level,description,apply_url,posted_at,route,source,is_active";

type JobRow = Omit<JobDetail, "match" | "reasons" | "contact" | "outreachId" | "applicationId" | "usage"> & {
  company_id: string | null;
};

/** One job for the detail screen (task T17, appflow.md section 8). Null when it does not exist. */
export async function getJobDetail(userId: string, jobId: string): Promise<JobDetail | null> {
  const supabase = await createClient();
  const { data: job, error } = await supabase.from("jobs").select(JOB_COLUMNS).eq("id", jobId).maybeSingle();
  if (error) {
    logger.error("jobs.detail_failed", { code: error.code });
    throw new AppError("INTERNAL", "This job could not be loaded. Try again in a moment.");
  }
  if (!job) return null;
  const row = job as JobRow;

  const [match, contacts, outreach, application, candidate] = await Promise.all([
    supabase
      .from("job_matches")
      .select("score,state")
      .eq("user_id", userId)
      .eq("job_id", jobId)
      .maybeSingle(),
    row.company_id
      ? supabase
          .from("contacts")
          .select("id,email,email_status,full_name,title,found_at")
          .eq("company_id", row.company_id)
          .eq("email_status", "valid")
          .limit(50)
      : Promise.resolve({ data: [] }),
    supabase
      .from("outreach_messages")
      .select("id")
      .eq("user_id", userId)
      .eq("job_id", jobId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("direct_applications")
      .select("id")
      .eq("user_id", userId)
      .eq("job_id", jobId)
      .limit(1)
      .maybeSingle(),
    supabase
      .from("candidate_profiles")
      .select(
        "search_profile,search_profile_updated_at,target_roles,target_locations,work_modes,job_types,experience_level",
      )
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  type ContactRow = {
    id: string;
    email: string;
    email_status: EmailStatus;
    full_name: string | null;
    title: string | null;
    found_at: string | null;
  };
  const picked = selectContact(
    ((contacts.data ?? []) as ContactRow[]).map((c) => ({
      id: c.id,
      email: c.email,
      emailStatus: c.email_status,
      fullName: c.full_name,
      title: c.title,
      foundAt: c.found_at,
    })),
    { title: row.title },
  );
  const contact: DetailContact | null = picked
    ? { fullName: picked.fullName ?? null, title: picked.title ?? null }
    : null;

  const metric = actionMetric(row.route, contact !== null);
  const usage = metric ? await getUsage(userId, metric) : null;

  const { company_id: _companyId, ...fields } = row;
  return {
    ...fields,
    match: (match.data as JobDetail["match"]) ?? null,
    reasons: matchReasons(
      {
        title: row.title,
        description: row.description,
        location: row.location,
        workMode: row.work_mode,
        jobType: row.job_type,
        experienceLevel: row.experience_level,
        postedAt: row.posted_at ? new Date(row.posted_at) : null,
      },
      candidate.data,
    ),
    contact,
    outreachId: (outreach.data as { id: string } | null)?.id ?? null,
    applicationId: (application.data as { id: string } | null)?.id ?? null,
    usage: usage ? { planName: usage.plan.name, used: usage.used, limit: usage.limit } : null,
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
