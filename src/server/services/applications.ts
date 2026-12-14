import "server-only";
import { RESUMES } from "@/config/constants";
import { getLLM, type LLMProvider } from "@/lib/ai";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import { prepareOne } from "@/lib/applications/prepare";
import {
  APPLICATION_STATUS_FILTERS,
  aiChanges,
  downloadFileBase,
  applyEdits,
  dismissFlag,
  openFlagCount,
  parseFlags,
  refreshFlags,
  replaceSection,
  snapshotProfile,
  type AiChanges,
  type DirectApplicationStatus,
  type RegenerateSection,
  type ReviewEdits,
  type ReviewFlags,
} from "@/lib/applications/review";
import { isEmptyProfile, toStructuredProfile } from "@/lib/documents/resume-structure";
import { renderCoverLetterPdf, renderResumePdf } from "@/lib/documents/pdf";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { consumeUsage, refundUsage } from "@/server/services/usage";

/**
 * Apply directly (task T18, Architecture 5.6). Starting a preparation counts one tailored application
 * against the plan; the prepare-application Edge Function does the tailoring. PDFs are generated after
 * the user approves the documents (the review screen, T19, calls generateApplicationPdfs).
 * Doorstep never submits anything to an employer.
 */

const BUCKET = "documents";
const RESTARTABLE = new Set(["failed", "cancelled"]);

/** Messages for the reasons create_direct_application raises (migration 0018). */
const CREATE_ERRORS: Record<string, [AppError["code"], string]> = {
  job_not_found: ["NOT_FOUND", "This job is no longer listed."],
  job_not_direct_apply: [
    "CONFLICT",
    "This job is set up for Outreach, so there is no application to prepare. Write an email instead.",
  ],
  job_not_in_feed: ["NOT_FOUND", "This job is not in your feed."],
  resume_not_found: ["VALIDATION", "Upload your resume in Profile first."],
};

async function primaryResume(userId: string): Promise<{ id: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes")
    .select("id,structured")
    .eq("user_id", userId)
    .order("is_primary", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("applications.resume_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your resume could not be loaded. Try again in a moment.");
  }
  if (!data) throw new AppError("VALIDATION", "Upload your resume in Profile first.");
  if (isEmptyProfile(toStructuredProfile((data as { structured: unknown }).structured))) {
    throw new AppError("VALIDATION", "Check and save your structured resume in Profile first.");
  }
  return { id: (data as { id: string }).id };
}

/**
 * "Prepare application" on a job. An application already preparing, ready or approved is returned as it
 * is (nothing counted). A failed or cancelled one starts again and counts again.
 */
export async function startApplication(userId: string, jobId: string): Promise<{ id: string }> {
  const supabase = await createClient();
  const { data: existing, error: readError } = await supabase
    .from("direct_applications")
    .select("id,status")
    .eq("user_id", userId)
    .eq("job_id", jobId)
    .maybeSingle();
  if (readError) {
    logger.error("applications.read_failed", { code: readError.code });
    throw new AppError("INTERNAL", "Your application could not be loaded. Try again in a moment.");
  }
  const current = existing as { id: string; status: string } | null;
  if (current && !RESTARTABLE.has(current.status)) return { id: current.id };

  const resume = await primaryResume(userId);
  await consumeUsage(
    userId,
    "tailored_applications",
    (plan) =>
      `You have used all ${plan.limits.tailored_applications} tailored applications on the ${plan.name} plan this month.`,
  );

  const { data, error } = await createAdminClient().rpc("create_direct_application", {
    p_user_id: userId,
    p_job_id: jobId,
    p_resume_id: resume.id,
  });
  if (error || !data) {
    await refundUsage(userId, "tailored_applications");
    const known = error ? CREATE_ERRORS[error.message] : undefined;
    if (known) throw new AppError(known[0], known[1]);
    logger.error("applications.create_failed", { code: error?.code });
    throw new AppError("INTERNAL", "The application could not be started. Try again in a moment.");
  }
  logger.info("applications.started", { restarted: Boolean(current) });
  return { id: (data as { id: string }).id };
}

/** Storage paths of the generated PDFs: under the owner's folder, which only they can read. */
export function generatedPaths(userId: string, applicationId: string) {
  const base = `${userId}/generated/${applicationId}`;
  return { resume: `${base}/resume.pdf`, coverLetter: `${base}/cover-letter.pdf` };
}

/**
 * Renders the approved tailored resume and cover letter to PDF and stores them (Architecture 5.6 step 6).
 * Only after the user approved the documents. Running it again replaces the files.
 */
export async function generateApplicationPdfs(
  userId: string,
  applicationId: string,
): Promise<{ resumePath: string; coverLetterPath: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("direct_applications")
    .select("id,status,tailored_resume,cover_letter,docs_approved_at")
    .eq("user_id", userId)
    .eq("id", applicationId)
    .maybeSingle();
  if (error) {
    logger.error("applications.pdf_read_failed", { code: error.code });
    throw new AppError("INTERNAL", "The application could not be loaded. Try again in a moment.");
  }
  const row = data as {
    status: string;
    tailored_resume: unknown;
    cover_letter: string | null;
    docs_approved_at: string | null;
  } | null;
  if (!row) throw new AppError("NOT_FOUND", "This application was not found.");
  if (!row.docs_approved_at || !["approved", "applied"].includes(row.status)) {
    throw new AppError("CONFLICT", "Approve the documents before downloading them.");
  }

  const profile = toStructuredProfile(row.tailored_resume);
  const [resumePdf, letterPdf] = await Promise.all([
    renderResumePdf(profile),
    renderCoverLetterPdf({
      profile,
      letter: row.cover_letter ?? "",
      date: new Date(row.docs_approved_at),
    }),
  ]);

  const paths = generatedPaths(userId, applicationId);
  const admin = createAdminClient();
  for (const [path, bytes] of [
    [paths.resume, resumePdf],
    [paths.coverLetter, letterPdf],
  ] as const) {
    const { error: uploadError } = await admin.storage
      .from(BUCKET)
      .upload(path, bytes, { contentType: "application/pdf", upsert: true });
    if (uploadError) {
      logger.error("applications.pdf_upload_failed", { reason: uploadError.name });
      throw new AppError("INTERNAL", "The PDFs could not be saved. Try again in a moment.");
    }
  }

  const { error: updateError } = await admin
    .from("direct_applications")
    .update({ pdf_resume_path: paths.resume, pdf_cover_letter_path: paths.coverLetter })
    .eq("id", applicationId)
    .eq("user_id", userId);
  if (updateError) {
    logger.error("applications.pdf_save_failed", { code: updateError.code });
    throw new AppError("INTERNAL", "The PDFs could not be saved. Try again in a moment.");
  }
  return { resumePath: paths.resume, coverLetterPath: paths.coverLetter };
}

// ---------------------------------------------------------------------------------------------------------
// Review screen and applications list (task T19, appflow.md 9).

export interface ApplicationListItem {
  id: string;
  status: DirectApplicationStatus;
  createdAt: string;
  updatedAt: string;
  appliedAt: string | null;
  jobId: string;
  title: string;
  company: string;
}

type JoinedJob<T> = T | T[] | null;
const one = <T>(value: JoinedJob<T>): T | null => (Array.isArray(value) ? (value[0] ?? null) : value);

/** The user's applications, newest first, optionally one status, plus the count per status. */
export async function listApplications(status: DirectApplicationStatus | null): Promise<{
  items: ApplicationListItem[];
  counts: Record<DirectApplicationStatus, number> & { all: number };
}> {
  const supabase = await createClient();
  let query = supabase
    .from("direct_applications")
    .select("id,status,created_at,updated_at,applied_at,job_id,job:jobs(title,company_name)")
    .order("updated_at", { ascending: false })
    .limit(200);
  if (status) query = query.eq("status", status);
  const [list, statuses] = await Promise.all([
    query,
    supabase.from("direct_applications").select("status").limit(2000),
  ]);
  if (list.error || statuses.error) {
    logger.error("applications.list_failed", { code: (list.error ?? statuses.error)?.code });
    throw new AppError("INTERNAL", "Your applications could not be loaded. Try again in a moment.");
  }
  const counts = Object.fromEntries([["all", 0], ...APPLICATION_STATUS_FILTERS.map((s) => [s, 0])]) as Record<
    DirectApplicationStatus,
    number
  > & { all: number };
  for (const row of (statuses.data ?? []) as Array<{ status: DirectApplicationStatus }>) {
    counts.all++;
    if (row.status in counts) counts[row.status]++;
  }
  const items = (
    (list.data ?? []) as Array<{
      id: string;
      status: DirectApplicationStatus;
      created_at: string;
      updated_at: string;
      applied_at: string | null;
      job_id: string;
      job: JoinedJob<{ title: string; company_name: string }>;
    }>
  ).map((r) => {
    const job = one(r.job);
    return {
      id: r.id,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      appliedAt: r.applied_at,
      jobId: r.job_id,
      title: job?.title ?? "Job",
      company: job?.company_name ?? "",
    };
  });
  return { items, counts };
}

export interface ApplicationReview {
  id: string;
  status: DirectApplicationStatus;
  failureReason: string | null;
  createdAt: string;
  docsApprovedAt: string | null;
  appliedAt: string | null;
  hasPdfs: boolean;
  job: { id: string; title: string; company: string; description: string; applyUrl: string | null };
  tailored: StructuredProfile | null;
  original: StructuredProfile;
  coverLetter: string;
  flags: ReviewFlags;
  openFlags: number;
  changes: AiChanges | null;
}

interface ReviewRow {
  id: string;
  status: DirectApplicationStatus;
  failure_reason: string | null;
  created_at: string;
  docs_approved_at: string | null;
  applied_at: string | null;
  pdf_resume_path: string | null;
  pdf_cover_letter_path: string | null;
  tailored_resume: unknown;
  cover_letter: string | null;
  ai_flags: unknown;
  resume_snapshot: unknown;
  job_id: string;
  job: JoinedJob<{
    title: string;
    company_name: string;
    description: string | null;
    apply_url: string | null;
  }>;
}

const REVIEW_COLUMNS =
  "id,status,failure_reason,created_at,docs_approved_at,applied_at,pdf_resume_path,pdf_cover_letter_path," +
  "tailored_resume,cover_letter,ai_flags,resume_snapshot,job_id," +
  "job:jobs(title,company_name,description,apply_url)";

/** Only http and https links are opened from the review screen. */
function safeApplyUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

async function readReviewRow(userId: string, applicationId: string): Promise<ReviewRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("direct_applications")
    .select(REVIEW_COLUMNS)
    .eq("user_id", userId)
    .eq("id", applicationId)
    .maybeSingle();
  if (error) {
    logger.error("applications.review_read_failed", { code: error.code });
    throw new AppError("INTERNAL", "The application could not be loaded. Try again in a moment.");
  }
  return (data as unknown as ReviewRow | null) ?? null;
}

async function requireReviewRow(userId: string, applicationId: string): Promise<ReviewRow> {
  const row = await readReviewRow(userId, applicationId);
  if (!row) throw new AppError("NOT_FOUND", "This application was not found.");
  return row;
}

export async function getApplicationReview(
  userId: string,
  applicationId: string,
): Promise<ApplicationReview | null> {
  const row = await readReviewRow(userId, applicationId);
  if (!row) return null;
  const job = one(row.job);
  const original = snapshotProfile(row.resume_snapshot);
  const tailored = row.tailored_resume ? toStructuredProfile(row.tailored_resume) : null;
  const flags = parseFlags(row.ai_flags);
  return {
    id: row.id,
    status: row.status,
    failureReason: row.failure_reason,
    createdAt: row.created_at,
    docsApprovedAt: row.docs_approved_at,
    appliedAt: row.applied_at,
    hasPdfs: Boolean(row.pdf_resume_path && row.pdf_cover_letter_path),
    job: {
      id: row.job_id,
      title: job?.title ?? "Job",
      company: job?.company_name ?? "",
      description: job?.description ?? "",
      applyUrl: safeApplyUrl(job?.apply_url),
    },
    tailored,
    original,
    coverLetter: row.cover_letter ?? "",
    flags,
    openFlags: openFlagCount(flags),
    changes: tailored ? aiChanges(original, tailored) : null,
  };
}

/** Marks this application's notifications (ready, failed) read when the user opens it. Best effort. */
export async function markApplicationNotificationsRead(applicationId: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("link", `/applications/${applicationId}`)
    .is("read_at", null);
  if (error) logger.warn("applications.notifications_read_failed", { code: error.code });
}

const NOT_EDITABLE = "This application can no longer be edited.";

async function saveReview(
  userId: string,
  applicationId: string,
  tailored: StructuredProfile,
  coverLetter: string,
  flags: ReviewFlags,
): Promise<void> {
  const { data, error } = await createAdminClient().rpc("save_application_review", {
    p_user_id: userId,
    p_id: applicationId,
    p_tailored_resume: tailored,
    p_cover_letter: coverLetter,
    p_ai_flags: flags,
  });
  if (error) {
    logger.error("applications.review_save_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your changes could not be saved. Try again in a moment.");
  }
  if (data !== true) throw new AppError("CONFLICT", NOT_EDITABLE);
}

function editableParts(row: ReviewRow) {
  if (row.status !== "ready_for_review" || !row.tailored_resume) throw new AppError("CONFLICT", NOT_EDITABLE);
  return {
    tailored: toStructuredProfile(row.tailored_resume),
    coverLetter: row.cover_letter ?? "",
    flags: parseFlags(row.ai_flags),
  };
}

/** Saves the user's edits. Flags whose text was edited away are resolved; edits never add flags. */
export async function saveApplicationEdits(
  userId: string,
  applicationId: string,
  edits: ReviewEdits,
): Promise<{ openFlags: number }> {
  const current = editableParts(await requireReviewRow(userId, applicationId));
  const tailored = applyEdits(current.tailored, edits);
  const flags = refreshFlags(current.flags, tailored, edits.coverLetter);
  await saveReview(userId, applicationId, tailored, edits.coverLetter, flags);
  logger.info("applications.edited", { openFlags: openFlagCount(flags) });
  return { openFlags: openFlagCount(flags) };
}

/** Dismisses one flag (the user checked it and it is true). */
export async function dismissApplicationFlag(
  userId: string,
  applicationId: string,
  index: number,
  value: string,
): Promise<{ openFlags: number }> {
  const current = editableParts(await requireReviewRow(userId, applicationId));
  if (current.flags.items[index]?.value !== value)
    throw new AppError("NOT_FOUND", "That check was not found. Reload the page.");
  const flags = dismissFlag(current.flags, index);
  await saveReview(userId, applicationId, current.tailored, current.coverLetter, flags);
  return { openFlags: openFlagCount(flags) };
}

/**
 * Writes one section again with the AI (appflow.md 9.3: counts toward limits). Uses the same prompt and
 * checks as the first preparation and keeps the user's edits elsewhere. The use is refunded if it fails.
 */
export async function regenerateApplicationSection(
  userId: string,
  applicationId: string,
  section: RegenerateSection,
  opts: { llm?: LLMProvider } = {},
): Promise<{ openFlags: number }> {
  const row = await requireReviewRow(userId, applicationId);
  const current = editableParts(row);
  const llm = opts.llm ?? getLLM();
  const job = one(row.job);

  await consumeUsage(
    userId,
    "tailored_applications",
    (plan) =>
      `You have used all ${plan.limits.tailored_applications} tailored applications on the ${plan.name} plan this month. Edit the text by hand instead.`,
  );
  let fresh;
  try {
    fresh = await prepareOne(llm, {
      id: applicationId,
      job: { title: job?.title ?? "", company: job?.company_name ?? "", description: job?.description ?? "" },
      resumeSnapshot: row.resume_snapshot,
    });
  } catch (error) {
    await refundUsage(userId, "tailored_applications");
    if (error instanceof AppError && error.code === "FEATURE_DISABLED") throw error;
    if (error instanceof AppError && error.code === "VALIDATION") {
      throw new AppError("VALIDATION", "Your resume has no experience or skills we could use.");
    }
    logger.error("applications.regenerate_failed", { section, e: error as Error });
    throw new AppError("AI_FAILED", "The AI could not write this section this time. Try again.");
  }

  const next = replaceSection(section, current, fresh);
  try {
    await saveReview(userId, applicationId, next.tailored, next.coverLetter, next.flags);
  } catch (error) {
    await refundUsage(userId, "tailored_applications");
    throw error;
  }
  logger.info("applications.regenerated", { section, openFlags: openFlagCount(next.flags) });
  return { openFlags: openFlagCount(next.flags) };
}

/** Transition errors the database raises (0008, 0019) in the user's words. */
function transitionError(message: string | undefined): AppError {
  if (message === "open_flags") {
    return new AppError("CONFLICT", "Resolve or dismiss every check before approving.");
  }
  if (message === "invalid_transition") {
    return new AppError("CONFLICT", "This application changed in the meantime. Reload the page.");
  }
  return new AppError("INTERNAL", "That did not work. Try again in a moment.");
}

async function transition(
  fn: "approve_direct_application" | "mark_applied" | "cancel_direct_application",
  userId: string,
  applicationId: string,
): Promise<void> {
  const { error } = await createAdminClient().rpc(fn, { p_user_id: userId, p_id: applicationId });
  if (error) {
    if (error.message !== "open_flags" && error.message !== "invalid_transition") {
      logger.error("applications.transition_failed", { fn, code: error.code });
    }
    throw transitionError(error.message);
  }
}

/**
 * Approves the documents and generates the PDFs. Approval stands even if the PDFs fail; they are made
 * again on download.
 */
export async function approveApplication(userId: string, applicationId: string): Promise<{ pdfs: boolean }> {
  await transition("approve_direct_application", userId, applicationId);
  try {
    await generateApplicationPdfs(userId, applicationId);
    return { pdfs: true };
  } catch {
    return { pdfs: false };
  }
}

export async function markApplicationApplied(userId: string, applicationId: string): Promise<void> {
  await transition("mark_applied", userId, applicationId);
}

export async function cancelApplication(userId: string, applicationId: string): Promise<void> {
  await transition("cancel_direct_application", userId, applicationId);
}

/** Prepares a failed or cancelled application again (counts again, like the first time). */
export async function retryApplication(userId: string, applicationId: string): Promise<{ id: string }> {
  const row = await requireReviewRow(userId, applicationId);
  if (!RESTARTABLE.has(row.status)) throw new AppError("CONFLICT", "This application is not stopped.");
  return startApplication(userId, row.job_id);
}

/** Short-lived download links for the approved PDFs, generated first when missing. */
export async function getApplicationDownloads(
  userId: string,
  applicationId: string,
): Promise<{ resume: string; coverLetter: string }> {
  const row = await requireReviewRow(userId, applicationId);
  if (!row.docs_approved_at || !["approved", "applied"].includes(row.status)) {
    throw new AppError("CONFLICT", "Approve the documents before downloading them.");
  }
  const paths =
    row.pdf_resume_path && row.pdf_cover_letter_path
      ? { resumePath: row.pdf_resume_path, coverLetterPath: row.pdf_cover_letter_path }
      : await generateApplicationPdfs(userId, applicationId);

  const job = one(row.job);
  const base = downloadFileBase(job?.company_name ?? "", job?.title ?? "");
  const supabase = await createClient();
  const sign = async (path: string, name: string) => {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(path, RESUMES.signedUrlSeconds, { download: name });
    if (error || !data?.signedUrl) {
      logger.error("applications.signed_url_failed", { reason: error?.name });
      throw new AppError("INTERNAL", "The download link could not be created. Try again in a moment.");
    }
    return data.signedUrl;
  };
  const [resume, coverLetter] = await Promise.all([
    sign(paths.resumePath, `${base}Resume.pdf`),
    sign(paths.coverLetterPath, `${base}Cover letter.pdf`),
  ]);
  return { resume, coverLetter };
}
