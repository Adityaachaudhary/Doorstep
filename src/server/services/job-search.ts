import "server-only";
import { JOB_SEARCH } from "@/config/constants";
import type { PlanConfig } from "@/config/plans";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getUsage, type UsageSummary } from "./usage";

/**
 * Per-user job searches from the web app (task T14): queue one (plan limit checked and counted in the
 * database, `request_job_search`), and read the latest run for the progress screen and the refresh
 * button. The search itself runs in the `run-job-search` Edge Function.
 */

export type SearchTrigger = "onboarding" | "manual";
export type SearchRunStatus = "queued" | "running" | "completed" | "failed";

export interface SearchRunView {
  id: string;
  status: SearchRunStatus;
  stage: "searching" | "matching" | null;
  trigger: "onboarding" | "manual" | "scheduled";
  matchesCreated: number;
  errorCode: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface SearchOverview {
  latest: SearchRunView | null;
  usage: UsageSummary;
  profileReady: boolean;
}

export const SEARCH_MESSAGES = {
  notReady: "Review your combined profile first. Doorstep searches with it.",
  limit: (plan: PlanConfig) =>
    `You have used all ${plan.limits.job_searches} job searches this month on the ${plan.name} plan.`,
  rateLimited: "You started several searches in a row. Wait a minute and try again.",
  failed: "Your job search could not be started. Try again in a moment.",
};

const RUN_COLUMNS = "id,status,stage,trigger,matches_created,error_code,created_at,finished_at";

interface RunRow {
  id: string;
  status: SearchRunStatus;
  stage: SearchRunView["stage"];
  trigger: SearchRunView["trigger"];
  matches_created: number;
  error_code: string | null;
  created_at: string;
  finished_at: string | null;
}

export function toRunView(row: RunRow): SearchRunView {
  return {
    id: row.id,
    status: row.status,
    stage: row.stage,
    trigger: row.trigger,
    matchesCreated: row.matches_created,
    errorCode: row.error_code,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

/** The user's most recent search. RLS limits the query to the signed-in user. */
export async function getLatestSearchRun(userId: string): Promise<SearchRunView | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_search_runs")
    .select(RUN_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("job_search.load_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your job search could not be loaded. Try again in a moment.");
  }
  return data ? toRunView(data as RunRow) : null;
}

async function isProfileReady(userId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("candidate_profiles")
    .select("search_profile_updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("job_search.profile_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your profile could not be loaded. Try again in a moment.");
  }
  return Boolean((data as { search_profile_updated_at: string | null } | null)?.search_profile_updated_at);
}

export async function getSearchOverview(userId: string): Promise<SearchOverview> {
  const [latest, usage, profileReady] = await Promise.all([
    getLatestSearchRun(userId),
    getUsage(userId, "job_searches"),
    isProfileReady(userId),
  ]);
  return { latest, usage, profileReady };
}

/**
 * For pages where the search status is extra (the jobs feed, onboarding step 5): a failure to load it
 * (already logged) gives null so the page still renders and says the search is unavailable.
 */
export async function loadSearchOverview(userId: string): Promise<SearchOverview | null> {
  try {
    return await getSearchOverview(userId);
  } catch (error) {
    if (error instanceof AppError) return null;
    throw error;
  }
}

/**
 * Queues a search for the signed-in user. Returns the run id (the active one if a search is already
 * queued or running, which is not counted again). Throws VALIDATION before step 4, PLAN_LIMIT when the
 * month's searches are used up, RATE_LIMITED on repeated presses.
 */
export async function requestJobSearch(userId: string, trigger: SearchTrigger): Promise<string> {
  if (!rateLimit(`job-search:${userId}`, JOB_SEARCH.refreshPerMinute, 60_000).allowed) {
    throw new AppError("RATE_LIMITED", SEARCH_MESSAGES.rateLimited);
  }
  if (!(await isProfileReady(userId))) throw new AppError("VALIDATION", SEARCH_MESSAGES.notReady);

  const { plan } = await getUsage(userId, "job_searches");
  const { data, error } = await createAdminClient().rpc("request_job_search", {
    p_user_id: userId,
    p_trigger: trigger,
    p_limit: plan.limits.job_searches,
  });
  if (error) {
    logger.error("job_search.request_failed", { code: error.code });
    throw new AppError("INTERNAL", SEARCH_MESSAGES.failed);
  }
  if (typeof data !== "string") throw new AppError("PLAN_LIMIT", SEARCH_MESSAGES.limit(plan));
  logger.info("job_search.queued", { trigger });
  return data;
}

/**
 * After onboarding step 4: start the first search automatically (PRD 7.3) unless the user already has one.
 * Never throws: the profile is saved either way, and step 5 offers a "Start" button.
 */
export async function startFirstSearch(userId: string): Promise<void> {
  try {
    if (await getLatestSearchRun(userId)) return;
    await requestJobSearch(userId, "onboarding");
  } catch (error) {
    logger.warn("job_search.first_not_started", { code: error instanceof AppError ? error.code : "unknown" });
  }
}
