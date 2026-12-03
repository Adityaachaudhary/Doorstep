import { JOB_SEARCH } from "@/config/constants";
import { escapeLike, pageRange, postedSince, type JobFilters } from "@/lib/jobs/filters";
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
}

export interface FeedResult {
  items: FeedItem[];
  total: number;
  counts: Record<"all" | "outreach" | "direct_apply" | "pending", number>;
  pageSize: number;
}

const COLUMNS =
  "job_id,score,state,title,company_name,location,work_mode,job_type,experience_level,route,posted_at";

/** Personalized feed from the user_feed view (RLS applies through security_invoker). */
export async function getJobFeed(filters: JobFilters): Promise<FeedResult> {
  const supabase = await createClient();

  let query = supabase.from("user_feed").select(COLUMNS, { count: "exact" });

  if (filters.status === "active") query = query.neq("state", "hidden");
  else query = query.eq("state", filters.status);

  if (filters.category !== "all") query = query.eq("route", filters.category);
  if (filters.q)
    query = query.textSearch("search_vector", filters.q, { type: "websearch", config: "english" });
  if (filters.workModes.length) query = query.in("work_mode", filters.workModes);
  if (filters.jobTypes.length) query = query.in("job_type", filters.jobTypes);
  if (filters.experience.length) query = query.in("experience_level", filters.experience);
  if (filters.company) query = query.ilike("company_name", `%${escapeLike(filters.company)}%`);
  if (filters.locations.length) {
    const clauses = filters.locations.map((l) => `location.ilike.%${escapeLike(l)}%`);
    query = query.or(clauses.join(","));
  }
  const since = postedSince(filters.posted);
  if (since) query = query.gte("posted_at", since.toISOString());

  query =
    filters.sort === "newest"
      ? query.order("posted_at", { ascending: false, nullsFirst: false })
      : query
          .order("score", { ascending: false })
          .order("posted_at", { ascending: false, nullsFirst: false });

  const { from, to } = pageRange(filters.page);
  const { data, count } = await query.range(from, to);

  // Tab counts ignore the category filter but respect the visibility status.
  const countFor = async (route?: JobRoute) => {
    let q = supabase.from("user_feed").select("job_id", { count: "exact", head: true });
    q = filters.status === "active" ? q.neq("state", "hidden") : q.eq("state", filters.status);
    if (route) q = q.eq("route", route);
    const { count: c } = await q;
    return c ?? 0;
  };
  const [all, outreach, direct, pending] = await Promise.all([
    countFor(),
    countFor("outreach"),
    countFor("direct_apply"),
    countFor("pending"),
  ]);

  return {
    items: (data ?? []) as unknown as FeedItem[],
    total: count ?? 0,
    counts: { all, outreach, direct_apply: direct, pending },
    pageSize: JOB_SEARCH.pageSize,
  };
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
