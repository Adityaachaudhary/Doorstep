import { createClient } from "@/lib/supabase/server";

export const OUTREACH_STATUSES = ["draft", "approved", "sent", "failed"] as const;
export const APPLICATION_STATUSES = ["preparing", "ready_for_review", "approved", "applied"] as const;

export interface DashboardData {
  outreachCounts: Record<(typeof OUTREACH_STATUSES)[number], number>;
  applicationCounts: Record<(typeof APPLICATION_STATUSES)[number], number>;
  recentOutreach: Array<{ id: string; status: string; created_at: string; title: string; company: string }>;
  recentApplications: Array<{
    id: string;
    status: string;
    created_at: string;
    title: string;
    company: string;
  }>;
  hasResume: boolean;
  hasPreferences: boolean;
  matchCount: number;
}

type JoinedJob = { title: string; company_name: string } | { title: string; company_name: string }[] | null;
const jobOf = (j: JoinedJob) => (Array.isArray(j) ? j[0] : j);

/** Counts and recent items for the dashboard. RLS limits every query to the signed-in user. */
export async function getDashboardData(userId: string): Promise<DashboardData> {
  const supabase = await createClient();

  const [outreach, applications, recentOutreach, recentApplications, resumes, prefs, matches] =
    await Promise.all([
      supabase.from("outreach_messages").select("status").limit(1000),
      supabase.from("direct_applications").select("status").limit(1000),
      supabase
        .from("outreach_messages")
        .select("id,status,created_at,job:jobs(title,company_name)")
        .order("created_at", { ascending: false })
        .limit(5),
      supabase
        .from("direct_applications")
        .select("id,status,created_at,job:jobs(title,company_name)")
        .order("created_at", { ascending: false })
        .limit(5),
      supabase.from("resumes").select("id", { count: "exact", head: true }),
      supabase
        .from("candidate_profiles")
        .select("target_roles,target_locations")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase.from("job_matches").select("job_id", { count: "exact", head: true }).neq("state", "hidden"),
    ]);

  const tally = <K extends string>(rows: Array<{ status: string }> | null, keys: readonly K[]) => {
    const out = Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
    for (const row of rows ?? [])
      if ((keys as readonly string[]).includes(row.status)) out[row.status as K] += 1;
    return out;
  };

  const shape = (rows: unknown) =>
    ((rows ?? []) as Array<{ id: string; status: string; created_at: string; job: JoinedJob }>).map((r) => ({
      id: r.id,
      status: r.status,
      created_at: r.created_at,
      title: jobOf(r.job)?.title ?? "Job",
      company: jobOf(r.job)?.company_name ?? "",
    }));

  const p = prefs.data as { target_roles: string[]; target_locations: string[] } | null;

  return {
    outreachCounts: tally(outreach.data as Array<{ status: string }> | null, OUTREACH_STATUSES),
    applicationCounts: tally(applications.data as Array<{ status: string }> | null, APPLICATION_STATUSES),
    recentOutreach: shape(recentOutreach.data),
    recentApplications: shape(recentApplications.data),
    hasResume: (resumes.count ?? 0) > 0,
    hasPreferences: Boolean(p && p.target_roles.length > 0 && p.target_locations.length > 0),
    matchCount: matches.count ?? 0,
  };
}
