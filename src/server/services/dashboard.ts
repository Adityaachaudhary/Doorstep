import "server-only";
import { DASHBOARD } from "@/config/constants";
import {
  buildActivity,
  type ActivityEvent,
  type ApplicationActivityRow,
  type OutreachActivityRow,
} from "@/lib/dashboard/activity";
import { logger } from "@/lib/logger";
import type { OnboardingStatus } from "@/lib/onboarding";
import { createClient } from "@/lib/supabase/server";
import { getOnboardingData } from "./onboarding";

export const OUTREACH_STATUSES = ["draft", "approved", "sent", "failed"] as const;
export const APPLICATION_STATUSES = ["preparing", "ready_for_review", "approved", "applied"] as const;

/** Latest changed items; `at` is when the item last changed. */
export interface RecentItem {
  id: string;
  status: string;
  at: string;
  title: string;
  company: string;
}

export interface DashboardData {
  outreachCounts: Record<(typeof OUTREACH_STATUSES)[number], number>;
  applicationCounts: Record<(typeof APPLICATION_STATUSES)[number], number>;
  /** Every outreach email or application, any status: zero means the section shows its empty state. */
  outreachTotal: number;
  applicationTotal: number;
  recentOutreach: RecentItem[];
  recentApplications: RecentItem[];
  activity: ActivityEvent[];
  /** First emails sent and how many of them the user marked as replied (T39). Follow-ups are not counted. */
  replies: { sent: number; replied: number };
  onboarding: OnboardingStatus;
  matchCount: number;
}

type JoinedJob = { title: string; company_name: string } | { title: string; company_name: string }[] | null;
type JoinedLead =
  | { company: { name: string } | { name: string }[] | null }
  | Array<{ company: { name: string } | { name: string }[] | null }>
  | null;
const first = <T>(j: T | T[] | null | undefined): T | null | undefined => (Array.isArray(j) ? j[0] : j);
const jobOf = (j: JoinedJob) => first(j);
/** A lead email (T37) has no job: its title says so and the company comes from the lead. */
const titled = <T extends { job: JoinedJob; lead?: JoinedLead }>(r: T) => {
  const leadCompany = first(first(r.lead ?? null)?.company ?? null)?.name;
  return {
    title: jobOf(r.job)?.title ?? (leadCompany ? "No job posted" : "Job"),
    company: jobOf(r.job)?.company_name ?? leadCompany ?? "",
  };
};

/**
 * Counts, recent items and activity for the dashboard. RLS limits every query to the signed-in user. Each
 * count is a database count (head request), so the figures equal the rows behind the filtered lists.
 */
export async function getDashboardData(userId: string): Promise<DashboardData> {
  const supabase = await createClient();

  const countOf = async (table: "outreach_messages" | "direct_applications", status?: string) => {
    let query = supabase.from(table).select("id", { count: "exact", head: true });
    if (status) query = query.eq("status", status);
    const { count, error } = await query;
    if (error) logger.warn("dashboard.count_failed", { code: error.code });
    return count ?? 0;
  };

  const [
    outreachCounts,
    applicationCounts,
    outreachTotal,
    applicationTotal,
    outreachRows,
    applicationRows,
    onboarding,
    matches,
    firstSent,
    replied,
  ] = await Promise.all([
    Promise.all(OUTREACH_STATUSES.map((s) => countOf("outreach_messages", s))),
    Promise.all(APPLICATION_STATUSES.map((s) => countOf("direct_applications", s))),
    countOf("outreach_messages"),
    countOf("direct_applications"),
    supabase
      .from("outreach_messages")
      .select(
        "id,status,type,created_at,updated_at,approved_at,sent_at,replied_at,bounced_at,error_code," +
          "job:jobs(title,company_name),lead:company_leads(company:companies(name))",
      )
      .order("updated_at", { ascending: false })
      .limit(DASHBOARD.activityRows),
    supabase
      .from("direct_applications")
      .select("id,status,created_at,updated_at,docs_approved_at,applied_at,job:jobs(title,company_name)")
      .order("updated_at", { ascending: false })
      .limit(DASHBOARD.activityRows),
    getOnboardingData(userId),
    supabase.from("job_matches").select("job_id", { count: "exact", head: true }).neq("state", "hidden"),
    supabase
      .from("outreach_messages")
      .select("id", { count: "exact", head: true })
      .eq("type", "initial")
      .eq("status", "sent"),
    supabase
      .from("outreach_messages")
      .select("id", { count: "exact", head: true })
      .eq("type", "initial")
      .eq("status", "sent")
      .not("replied_at", "is", null),
  ]);

  const outreach = (
    (outreachRows.data ?? []) as unknown as Array<
      Omit<OutreachActivityRow, "title" | "company"> & { job: JoinedJob; lead: JoinedLead }
    >
  ).map((r) => ({ ...r, ...titled(r) }));
  const applications = (
    (applicationRows.data ?? []) as Array<
      Omit<ApplicationActivityRow, "title" | "company"> & { job: JoinedJob }
    >
  ).map((r) => ({ ...r, ...titled(r) }));

  // Rows arrive newest change first.
  const recent = (
    rows: Array<{ id: string; status: string; updated_at: string; title: string; company: string }>,
  ) =>
    rows
      .slice(0, DASHBOARD.recentItems)
      .map(({ id, status, updated_at, title, company }) => ({ id, status, at: updated_at, title, company }));

  return {
    outreachCounts: Object.fromEntries(
      OUTREACH_STATUSES.map((s, i) => [s, outreachCounts[i] ?? 0]),
    ) as DashboardData["outreachCounts"],
    applicationCounts: Object.fromEntries(
      APPLICATION_STATUSES.map((s, i) => [s, applicationCounts[i] ?? 0]),
    ) as DashboardData["applicationCounts"],
    outreachTotal,
    applicationTotal,
    recentOutreach: recent(outreach),
    recentApplications: recent(applications),
    activity: buildActivity(outreach, applications, DASHBOARD.activityItems),
    replies: { sent: firstSent.count ?? 0, replied: replied.count ?? 0 },
    onboarding: onboarding.status,
    matchCount: matches.count ?? 0,
  };
}
