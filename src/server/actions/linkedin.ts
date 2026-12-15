"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { LINKEDIN_IMPORT, RESUME_PARSING } from "@/config/constants";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { INVALID_URL_MESSAGE } from "@/lib/linkedin";
import { logger } from "@/lib/logger";
import { enforceUserRateLimit } from "@/lib/rate-limit";
import { profileChoicesSchema } from "@/lib/matching/merge";
import { resumeEditorSchema } from "@/lib/validation/resume";
import { uploadFinishSchema, uploadRequestSchema } from "@/lib/validation/upload";
import { getCurrentUser } from "@/server/services/auth";
import type { UploadTicket } from "@/server/services/uploads";
import {
  createLinkedInUploadTicket,
  deleteLinkedInData,
  importLinkedInText,
  importLinkedInUpload,
  importLinkedInUrl,
  restructureLinkedIn,
  saveLinkedInDetails,
  type LinkedInDetails,
} from "@/server/services/linkedin";
import { startFirstSearch } from "@/server/services/job-search";
import { confirmSearchProfile, refreshSearchProfile } from "@/server/services/search-profile";

const idSchema = z.string().uuid();
const urlSchema = z
  .string()
  .trim()
  .min(1, INVALID_URL_MESSAGE)
  .max(LINKEDIN_IMPORT.maxUrlLength, INVALID_URL_MESSAGE);
const pasteSchema = z
  .string()
  .max(RESUME_PARSING.maxTextChars * 2, "This text is too long. Paste only your LinkedIn profile.");

async function signedInUserId(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  return (await getCurrentUser())?.id ?? null;
}

async function changed(userId: string) {
  await refreshSearchProfile(userId);
  revalidatePath("/onboarding");
  revalidatePath("/profile");
  revalidatePath("/dashboard");
}

async function run<T>(
  event: string,
  body: (userId: string) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    return await body(userId);
  } catch (error) {
    return toFailure(error, (e) => logger.error(event, { e: e as Error }));
  }
}

/** Onboarding step 3, primary input. Returns FEATURE_DISABLED while the gated provider is off. */
export async function importLinkedInUrlAction(url: unknown): Promise<ActionResult<LinkedInDetails>> {
  return run("linkedin.url_error", async (userId) => {
    const parsed = urlSchema.safeParse(url);
    if (!parsed.success) return fail("VALIDATION", INVALID_URL_MESSAGE, { url: [INVALID_URL_MESSAGE] });
    enforceUserRateLimit("linkedinImport", userId);
    const result = await importLinkedInUrl(userId, parsed.data);
    await changed(userId);
    return ok(result);
  });
}

/**
 * Profile PDF or data export (ZIP or CSV). The browser uploads the file straight to Storage (D-056): this
 * returns the signed upload token, then `finishLinkedInUploadAction` imports the file and removes it.
 */
export async function startLinkedInUploadAction(request: unknown): Promise<ActionResult<UploadTicket>> {
  return run("linkedin.upload_start_error", async (userId) => {
    const parsed = uploadRequestSchema.safeParse(request);
    if (!parsed.success) return fail("VALIDATION", "Choose a file.");
    enforceUserRateLimit("uploadStart", userId);
    return ok(await createLinkedInUploadTicket(userId, parsed.data));
  });
}

export async function finishLinkedInUploadAction(input: unknown): Promise<ActionResult<LinkedInDetails>> {
  return run("linkedin.file_error", async (userId) => {
    const parsed = uploadFinishSchema.safeParse(input);
    if (!parsed.success) return fail("VALIDATION", "Choose the file and try again.");
    enforceUserRateLimit("linkedinImport", userId);
    const result = await importLinkedInUpload(userId, parsed.data.path);
    await changed(userId);
    return ok(result);
  });
}

export async function importLinkedInTextAction(text: unknown): Promise<ActionResult<LinkedInDetails>> {
  return run("linkedin.paste_error", async (userId) => {
    const parsed = pasteSchema.safeParse(text);
    if (!parsed.success)
      return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Paste your profile text.");
    enforceUserRateLimit("linkedinImport", userId);
    const result = await importLinkedInText(userId, parsed.data);
    await changed(userId);
    return ok(result);
  });
}

export async function restructureLinkedInAction(importId: unknown): Promise<ActionResult<LinkedInDetails>> {
  return run("linkedin.restructure_error", async (userId) => {
    const id = idSchema.safeParse(importId);
    if (!id.success) return fail("VALIDATION", "This LinkedIn import no longer exists.");
    enforceUserRateLimit("linkedinImport", userId);
    const result = await restructureLinkedIn(userId, id.data);
    await changed(userId);
    return ok(result);
  });
}

export async function saveLinkedInDetailsAction(
  importId: unknown,
  input: unknown,
): Promise<ActionResult<null>> {
  return run("linkedin.save_error", async (userId) => {
    const id = idSchema.safeParse(importId);
    if (!id.success) return fail("VALIDATION", "This LinkedIn import no longer exists.");
    const parsed = resumeEditorSchema.safeParse(input);
    if (!parsed.success) {
      return fail("VALIDATION", "Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors);
    }
    await saveLinkedInDetails(userId, id.data, parsed.data);
    await changed(userId);
    return ok(null);
  });
}

export async function deleteLinkedInDataAction(): Promise<ActionResult<null>> {
  return run("linkedin.delete_error", async (userId) => {
    await deleteLinkedInData(userId);
    await changed(userId);
    return ok(null);
  });
}

/** Onboarding step 4: save the answers to conflicts and the search profile. */
export async function confirmSearchProfileAction(choices: unknown): Promise<ActionResult<null>> {
  return run("search_profile.confirm_error", async (userId) => {
    const parsed = profileChoicesSchema.safeParse(choices ?? {});
    if (!parsed.success) return fail("VALIDATION", "Choose which value to use for each difference.");
    await confirmSearchProfile(userId, parsed.data);
    // PRD 7.3: the first job search starts by itself once the profile is confirmed (task T14).
    await startFirstSearch(userId);
    revalidatePath("/onboarding");
    revalidatePath("/profile");
    revalidatePath("/dashboard");
    return ok(null);
  });
}
