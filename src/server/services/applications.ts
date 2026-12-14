import "server-only";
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
