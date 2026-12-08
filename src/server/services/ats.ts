import "server-only";
import { ATS } from "@/config/constants";
import { getLLM, type LLMProvider } from "@/lib/ai";
import { atsReportSchema, scoreResume, type AtsReport, type SuggestionsStatus } from "@/lib/documents/ats";
import { generateAtsSuggestions } from "@/lib/documents/ats-suggestions";
import { hasUsableText } from "@/lib/documents/parse";
import { isEmptyProfile, toStructuredProfile } from "@/lib/documents/resume-structure";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { consumeUsage, getUsage, type UsageSummary } from "./usage";

/**
 * ATS resume check (task T11). Scoring is deterministic (`lib/documents/ats.ts`); AI suggestions are an
 * optional extra. Reports are written with the service-role client (users can read and delete their own
 * rows, not write them), always for the signed-in user's id.
 */

export interface AtsResult {
  id: string;
  score: number;
  report: AtsReport;
  createdAt: string;
}

export interface AtsJobChoice {
  id: string;
  title: string;
  company: string;
}

export interface AtsOverview {
  /** Why a check cannot run yet, or null when it can. */
  blocker: string | null;
  latest: AtsResult | null;
  jobs: AtsJobChoice[];
  usage: UsageSummary;
}

export const ATS_MESSAGES = {
  noResume: "Upload your resume first, under Profile > Resume.",
  noText:
    "We could not read text from your resume, and applicant tracking systems would not either. Upload a PDF or Word file with selectable text, or paste your resume text under Profile > Resume.",
  noDetails: "Check and save your resume details under Profile > Resume first.",
  rateLimited: "You started several checks in a row. Wait a minute and try again.",
  jobNotFound: "This job is no longer in your feed. Choose another job or check without one.",
  limit: (planName: string, limit: number | null) =>
    `You have used all ${limit ?? 0} ATS checks included in the ${planName} plan this month. Your last report stays available.`,
} as const;

interface ResumeRow {
  id: string;
  parsed_text: string;
  structured: unknown;
}

async function loadResume(userId: string): Promise<ResumeRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes")
    .select("id,parsed_text,structured")
    .eq("user_id", userId)
    .order("is_primary", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("ats.resume_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your resume could not be loaded.");
  }
  return data as ResumeRow | null;
}

function blockerFor(row: ResumeRow | null): string | null {
  if (!row) return ATS_MESSAGES.noResume;
  if (!hasUsableText(row.parsed_text)) return ATS_MESSAGES.noText;
  if (isEmptyProfile(toStructuredProfile(row.structured))) return ATS_MESSAGES.noDetails;
  return null;
}

/** A job from the user's own feed (Doorstep's search); never a job the user typed in. */
async function loadFeedJob(userId: string, jobId: string) {
  const supabase = await createClient();
  const match = await supabase
    .from("job_matches")
    .select("job_id")
    .eq("user_id", userId)
    .eq("job_id", jobId)
    .maybeSingle();
  if (!match.data) throw new AppError("NOT_FOUND", ATS_MESSAGES.jobNotFound);
  const { data } = await supabase
    .from("jobs")
    .select("id,title,company_name,description")
    .eq("id", jobId)
    .maybeSingle();
  if (!data) throw new AppError("NOT_FOUND", ATS_MESSAGES.jobNotFound);
  return data as { id: string; title: string; company_name: string; description: string };
}

function toResult(row: { id: string; score: number; report: unknown; created_at: string }): AtsResult | null {
  const report = atsReportSchema.safeParse(row.report);
  if (!report.success) return null;
  return { id: row.id, score: row.score, report: report.data, createdAt: row.created_at };
}

export async function getLatestAtsCheck(userId: string): Promise<AtsResult | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ats_checks")
    .select("id,score,report,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) logger.error("ats.latest_failed", { code: error.code });
  return data ? toResult(data) : null;
}

async function listFeedJobs(userId: string): Promise<AtsJobChoice[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("user_feed")
    .select("job_id,title,company_name")
    .eq("user_id", userId)
    .neq("state", "hidden")
    .order("matched_at", { ascending: false })
    .limit(ATS.jobChoices);
  if (error) logger.error("ats.jobs_failed", { code: error.code });
  return ((data ?? []) as Array<{ job_id: string; title: string; company_name: string }>).map((j) => ({
    id: j.job_id,
    title: j.title,
    company: j.company_name,
  }));
}

export async function getAtsOverview(userId: string): Promise<AtsOverview> {
  const [resume, latest, jobs, usage] = await Promise.all([
    loadResume(userId),
    getLatestAtsCheck(userId),
    listFeedJobs(userId),
    getUsage(userId, "ats_checks"),
  ]);
  return { blocker: blockerFor(resume), latest, jobs, usage };
}

export async function runAtsCheck(
  userId: string,
  opts: { jobId?: string | null; llm?: LLMProvider } = {},
): Promise<AtsResult> {
  if (!rateLimit(`ats:${userId}`, ATS.perMinute, 60_000).allowed) {
    throw new AppError("RATE_LIMITED", ATS_MESSAGES.rateLimited);
  }

  const resume = await loadResume(userId);
  const blocker = blockerFor(resume);
  if (blocker || !resume) throw new AppError("VALIDATION", blocker ?? ATS_MESSAGES.noResume);

  const supabase = await createClient();
  const prefs = await supabase
    .from("candidate_profiles")
    .select("target_roles")
    .eq("user_id", userId)
    .maybeSingle();
  const targetRoles = ((prefs.data as { target_roles?: string[] } | null)?.target_roles ?? []).filter(
    Boolean,
  );
  const job = opts.jobId ? await loadFeedJob(userId, opts.jobId) : null;
  const jobText = job ? { title: job.title, description: job.description } : null;

  const profile = toStructuredProfile(resume.structured);
  const scored = scoreResume({ text: resume.parsed_text, profile, targetRoles, job: jobText });

  // Counted only once the check is certain to produce a report.
  await consumeUsage(userId, "ats_checks", (plan) => ATS_MESSAGES.limit(plan.name, plan.limits.ats_checks));

  let suggestions: string[] = [];
  let suggestionsStatus: SuggestionsStatus = "unavailable";
  try {
    const llm = opts.llm ?? getLLM();
    suggestions = await generateAtsSuggestions(llm, {
      text: resume.parsed_text,
      checks: scored.checks,
      job: jobText,
    });
    suggestionsStatus = "done";
  } catch (error) {
    if (!(error instanceof AppError && error.code === "FEATURE_DISABLED")) {
      suggestionsStatus = "failed";
      logger.warn("ats.suggestions_failed", { code: error instanceof AppError ? error.code : "UNKNOWN" });
    }
  }

  const report: AtsReport = {
    version: 1,
    checks: scored.checks,
    keywords: scored.keywords,
    words: scored.words,
    job: job ? { id: job.id, title: job.title, company: job.company_name } : null,
    suggestions,
    suggestionsStatus,
  };

  const { data, error } = await createAdminClient()
    .from("ats_checks")
    .insert({ user_id: userId, resume_id: resume.id, job_id: job?.id ?? null, score: scored.score, report })
    .select("id,score,report,created_at")
    .single();
  if (error || !data) {
    logger.error("ats.save_failed", { code: error?.code });
    throw new AppError("INTERNAL", "Your report could not be saved. Try again in a moment.");
  }

  logger.info("ats.checked", {
    score: scored.score,
    withJob: Boolean(job),
    failed: scored.checks.filter((c) => c.status === "fail").length,
    suggestions: suggestionsStatus,
  });
  const result = toResult(data);
  if (!result) throw new AppError("INTERNAL", "Your report could not be saved. Try again in a moment.");
  return result;
}
