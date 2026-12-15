"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { RESUME_PARSING } from "@/config/constants";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { enforceUserRateLimit } from "@/lib/rate-limit";
import { resumeEditorSchema } from "@/lib/validation/resume";
import { uploadFinishSchema, uploadRequestSchema } from "@/lib/validation/upload";
import { getCurrentUser } from "@/server/services/auth";
import {
  readResume,
  savePastedResumeText,
  saveResumeDetails,
  type ResumeDetails,
} from "@/server/services/resume-parsing";
import {
  completeResumeUpload,
  createResumeDownloadUrl,
  createResumeUploadTicket,
  deleteResume,
  type ResumeSummary,
} from "@/server/services/resumes";
import type { UploadTicket } from "@/server/services/uploads";
import { refreshSearchProfile } from "@/server/services/search-profile";

const resumeIdSchema = z.string().uuid();

function refresh() {
  revalidatePath("/onboarding");
  revalidatePath("/profile");
  revalidatePath("/dashboard");
}

async function signedInUserId(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  return (await getCurrentUser())?.id ?? null;
}

/**
 * Onboarding step 2 and Profile > Resume (task T08). The browser uploads the file straight to Storage
 * (D-056): this returns the signed upload token, then `finishResumeUploadAction` checks and records it.
 * A successful upload replaces the user's previous resume (D-031).
 */
export async function startResumeUploadAction(request: unknown): Promise<ActionResult<UploadTicket>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const parsed = uploadRequestSchema.safeParse(request);
    if (!parsed.success) {
      return fail("VALIDATION", "Choose your resume file.", { resume: ["Choose your resume file."] });
    }
    enforceUserRateLimit("uploadStart", userId);
    return ok(await createResumeUploadTicket(userId, parsed.data));
  } catch (error) {
    return toFailure(error, (e) => logger.error("resumes.upload_start_error", { e: e as Error }));
  }
}

export async function finishResumeUploadAction(input: unknown): Promise<ActionResult<ResumeSummary>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const parsed = uploadFinishSchema.safeParse(input);
    if (!parsed.success) return fail("VALIDATION", "Choose your resume file and try again.");
    enforceUserRateLimit("resumeUpload", userId);
    const resume = await completeResumeUpload(userId, parsed.data.path, parsed.data.fileName);
    await refreshSearchProfile(userId);
    refresh();
    return ok(resume);
  } catch (error) {
    return toFailure(error, (e) => logger.error("resumes.upload_error", { e: e as Error }));
  }
}

export async function deleteResumeAction(resumeId: unknown): Promise<ActionResult<null>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const id = resumeIdSchema.safeParse(resumeId);
    if (!id.success) return fail("VALIDATION", "This resume no longer exists.");
    await deleteResume(userId, id.data);
    await refreshSearchProfile(userId);
    refresh();
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("resumes.delete_error", { e: e as Error }));
  }
}

/** Returns a signed link valid for a minute; the browser opens it straight away. */
export async function getResumeDownloadUrlAction(resumeId: unknown): Promise<ActionResult<{ url: string }>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const id = resumeIdSchema.safeParse(resumeId);
    if (!id.success) return fail("VALIDATION", "This resume no longer exists.");
    return ok({ url: await createResumeDownloadUrl(userId, id.data) });
  } catch (error) {
    return toFailure(error, (e) => logger.error("resumes.download_error", { e: e as Error }));
  }
}

/** Reads the stored file and structures it (task T09). `restructure` replaces an existing draft ("Try again"). */
export async function readResumeAction(
  resumeId: unknown,
  restructure: unknown = false,
): Promise<ActionResult<ResumeDetails>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const id = resumeIdSchema.safeParse(resumeId);
    if (!id.success) return fail("VALIDATION", "This resume no longer exists.");
    enforceUserRateLimit("resumeRead", userId);
    const result = await readResume(userId, id.data, { restructure: restructure === true });
    await refreshSearchProfile(userId);
    refresh();
    return ok(result);
  } catch (error) {
    return toFailure(error, (e) => logger.error("resume_read.read_error", { e: e as Error }));
  }
}

const pastedSchema = z
  .string()
  .max(RESUME_PARSING.maxTextChars * 2, "This text is too long. Paste only your resume.");

/** The paste path when the file has no readable text. */
export async function pasteResumeTextAction(
  resumeId: unknown,
  pasted: unknown,
): Promise<ActionResult<ResumeDetails>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const id = resumeIdSchema.safeParse(resumeId);
    if (!id.success) return fail("VALIDATION", "This resume no longer exists.");
    const text = pastedSchema.safeParse(pasted);
    if (!text.success) return fail("VALIDATION", text.error.issues[0]?.message ?? "Paste your resume text.");
    enforceUserRateLimit("resumeRead", userId);
    const result = await savePastedResumeText(userId, id.data, text.data);
    await refreshSearchProfile(userId);
    refresh();
    return ok(result);
  } catch (error) {
    return toFailure(error, (e) => logger.error("resume_read.paste_error", { e: e as Error }));
  }
}

/** Saves the reviewed resume details (the confirm step of onboarding step 2). */
export async function saveResumeDetailsAction(
  resumeId: unknown,
  input: unknown,
): Promise<ActionResult<null>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const id = resumeIdSchema.safeParse(resumeId);
    if (!id.success) return fail("VALIDATION", "This resume no longer exists.");
    const parsed = resumeEditorSchema.safeParse(input);
    if (!parsed.success) {
      return fail("VALIDATION", "Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors);
    }
    await saveResumeDetails(userId, id.data, parsed.data);
    await refreshSearchProfile(userId);
    refresh();
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("resume_read.save_error", { e: e as Error }));
  }
}
