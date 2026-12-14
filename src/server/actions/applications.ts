"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { REGENERATE_SECTIONS, reviewEditsSchema } from "@/lib/applications/review";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { enforceUserRateLimit } from "@/lib/rate-limit";
import {
  approveApplication,
  cancelApplication,
  dismissApplicationFlag,
  getApplicationDownloads,
  markApplicationApplied,
  regenerateApplicationSection,
  retryApplication,
  saveApplicationEdits,
  startApplication,
} from "@/server/services/applications";
import { getCurrentUser } from "@/server/services/auth";

const idSchema = z.string().uuid();

/**
 * Apply directly actions (tasks T18 and T19). Every action checks the signed-in user; the database checks
 * ownership and the allowed status transitions again. Doorstep never submits anything to an employer.
 */
async function withUser<T>(event: string, run: (userId: string) => Promise<T>): Promise<ActionResult<T>> {
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
    const user = await getCurrentUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    return ok(await run(user.id));
  } catch (error) {
    return toFailure(error, (e) => logger.error(event, { e: e as Error }));
  }
}

function refresh(applicationId?: string, jobId?: string) {
  revalidatePath("/applications");
  revalidatePath("/dashboard");
  if (applicationId) revalidatePath(`/applications/${applicationId}`);
  if (jobId) revalidatePath(`/jobs/${jobId}`);
}

/**
 * "Prepare application" on an Apply directly job (task T18): counts one tailored application against the
 * plan and queues the preparation (status preparing).
 */
export async function prepareApplicationAction(jobId: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = idSchema.safeParse(jobId);
  if (!parsed.success) return fail("VALIDATION", "That job could not be found.");
  return withUser("applications.prepare_error", async (userId) => {
    enforceUserRateLimit("applicationPrepare", userId);
    const result = await startApplication(userId, parsed.data);
    refresh(result.id, parsed.data);
    return result;
  });
}

async function byId<T>(
  event: string,
  id: unknown,
  run: (userId: string, applicationId: string) => Promise<T>,
): Promise<ActionResult<T>> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("VALIDATION", "That application could not be found.");
  const applicationId = parsed.data;
  return withUser(event, async (userId) => {
    const result = await run(userId, applicationId);
    refresh(applicationId);
    return result;
  });
}

/** Saves the user's edits to the tailored resume and cover letter (only while ready for review). */
export async function saveApplicationEditsAction(
  id: unknown,
  values: unknown,
): Promise<ActionResult<{ openFlags: number }>> {
  const parsed = reviewEditsSchema.safeParse(values);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Check the highlighted fields.");
  }
  return byId("applications.save_error", id, (userId, appId) =>
    saveApplicationEdits(userId, appId, parsed.data),
  );
}

export async function dismissApplicationFlagAction(
  id: unknown,
  flag: unknown,
): Promise<ActionResult<{ openFlags: number }>> {
  const parsed = z
    .object({ index: z.number().int().min(0).max(500), value: z.string().max(200) })
    .safeParse(flag);
  if (!parsed.success) return fail("VALIDATION", "That check was not found. Reload the page.");
  return byId("applications.dismiss_error", id, (userId, appId) =>
    dismissApplicationFlag(userId, appId, parsed.data.index, parsed.data.value),
  );
}

/** Writes one section again with the AI; counts one tailored application. */
export async function regenerateApplicationSectionAction(
  id: unknown,
  section: unknown,
): Promise<ActionResult<{ openFlags: number }>> {
  const parsed = z.enum(REGENERATE_SECTIONS).safeParse(section);
  if (!parsed.success) return fail("VALIDATION", "That section cannot be written again.");
  return byId("applications.regenerate_error", id, (userId, appId) => {
    enforceUserRateLimit("applicationRegenerate", userId);
    return regenerateApplicationSection(userId, appId, parsed.data);
  });
}

/** The user approves the documents (refused while checks are open); the PDFs are generated. */
export async function approveApplicationAction(id: unknown): Promise<ActionResult<{ pdfs: boolean }>> {
  return byId("applications.approve_error", id, approveApplication);
}

/** The user reports that they applied on the employer's site. Doorstep never submits anything itself. */
export async function markAppliedAction(id: unknown): Promise<ActionResult<null>> {
  return byId("applications.applied_error", id, async (userId, appId) => {
    await markApplicationApplied(userId, appId);
    return null;
  });
}

export async function cancelApplicationAction(id: unknown): Promise<ActionResult<null>> {
  return byId("applications.cancel_error", id, async (userId, appId) => {
    await cancelApplication(userId, appId);
    return null;
  });
}

/** Prepares a failed or cancelled application again; counts one tailored application. */
export async function retryApplicationAction(id: unknown): Promise<ActionResult<{ id: string }>> {
  return byId("applications.retry_error", id, (userId, appId) => {
    enforceUserRateLimit("applicationPrepare", userId);
    return retryApplication(userId, appId);
  });
}

/** Short-lived links to the approved PDFs. */
export async function applicationDownloadsAction(
  id: unknown,
): Promise<ActionResult<{ resume: string; coverLetter: string }>> {
  return byId("applications.download_error", id, getApplicationDownloads);
}
