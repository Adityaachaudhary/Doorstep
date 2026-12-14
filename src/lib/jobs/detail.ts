import type { UsageMetric } from "@/config/plans";
import { parseSearchInput } from "@/lib/matching/run-search";
import { scoreJob, type ScorableJob } from "@/lib/matching/score";
import type { JobRoute } from "@/types/domain";

/**
 * Pure helpers for the job detail screen (task T17, docs/appflow.md section 8): which action the job
 * offers, the plan-limit message, and why the job matches. No data access here.
 */

export interface DetailContact {
  fullName: string | null;
  title: string | null;
}

export interface DetailUsage {
  planName: string;
  used: number;
  limit: number | null;
}

export type JobAction =
  | { kind: "view_draft"; href: string }
  | { kind: "view_application"; href: string }
  | { kind: "inactive" }
  | { kind: "checking" }
  | { kind: "write_email"; contact: DetailContact }
  | { kind: "no_contact" }
  | { kind: "prepare_application" }
  | { kind: "limit"; button: "Write email" | "Prepare application"; message: string };

/** The plan metric each action uses: drafting an email or tailoring an application. */
export function actionMetric(route: JobRoute, hasContact: boolean): UsageMetric | null {
  if (route === "pending") return null;
  if (route === "outreach") return hasContact ? "drafts_generated" : null;
  return "tailored_applications";
}

const METRIC_NOUN: Partial<Record<UsageMetric, string>> = {
  drafts_generated: "email drafts",
  tailored_applications: "tailored applications",
};

export function limitMessage(metric: UsageMetric, usage: DetailUsage): string {
  const noun = METRIC_NOUN[metric] ?? "uses";
  return `You have used all ${usage.limit} ${noun} on the ${usage.planName} plan this month.`;
}

const limitReached = (usage: DetailUsage | null) =>
  usage !== null && usage.limit !== null && usage.used >= usage.limit;

/**
 * The action area, in order: an item the user already started wins; then a job that is no longer listed
 * offers nothing; then a job still being checked waits; then the plan limit; then the action for the
 * category. An Outreach job whose verified contact is not visible offers nothing: an email needs that
 * contact, and only Apply directly jobs get applications (one category per job in V1).
 */
export function decideJobAction(input: {
  route: JobRoute;
  isActive: boolean;
  outreachId: string | null;
  applicationId: string | null;
  contact: DetailContact | null;
  usage: DetailUsage | null;
}): JobAction {
  if (input.outreachId) return { kind: "view_draft", href: `/outreach/${input.outreachId}` };
  if (input.applicationId) return { kind: "view_application", href: `/applications/${input.applicationId}` };
  if (!input.isActive) return { kind: "inactive" };
  if (input.route === "pending") return { kind: "checking" };

  if (input.route === "outreach" && input.contact === null) return { kind: "no_contact" };
  const outreach = input.route === "outreach";
  const metric = actionMetric(input.route, input.contact !== null)!;
  if (limitReached(input.usage)) {
    return {
      kind: "limit",
      button: outreach ? "Write email" : "Prepare application",
      message: limitMessage(metric, input.usage!),
    };
  }
  if (outreach) return { kind: "write_email", contact: input.contact! };
  return { kind: "prepare_application" };
}

/**
 * Why the job fits, from the same deterministic scoring that ranked it (no AI). Empty when the user has no
 * confirmed search profile. `candidate` is the user's candidate_profiles row.
 */
export function matchReasons(job: ScorableJob, candidate: unknown, now = new Date()): string[] {
  if (!candidate || typeof candidate !== "object") return [];
  const c = candidate as Record<string, unknown>;
  const input = parseSearchInput({
    ...c,
    search_profile_ready: Boolean(c.search_profile_updated_at),
  });
  if (!input) return [];
  return scoreJob(job, input.profile, input.preferences, now).reasons;
}
