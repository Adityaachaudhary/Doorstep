"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { enforceUserRateLimit } from "@/lib/rate-limit";
import { draftEditsSchema } from "@/lib/outreach/draft";
import { getCurrentUser } from "@/server/services/auth";
import {
  approveOutreach,
  createOutreachDraft,
  markOutreachBounced,
  markOutreachReplied,
  retryOutreach,
  saveOutreachDraft,
  setFollowupsEnabled,
  skipOutreach,
  unapproveOutreach,
} from "@/server/services/outreach";

/**
 * Outreach actions (task T21). Every action checks the signed-in user; the database checks ownership and
 * the allowed status changes again. Nothing here sends email: an approved email is sent by send-outreach
 * (task T22), and only after the user approved that specific email.
 */

const idSchema = z.string().uuid();

async function run<T>(event: string, id: unknown, fn: (userId: string, id: string) => Promise<T>) {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return fail("VALIDATION", "That email could not be found.");
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
    const user = await getCurrentUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const result = await fn(user.id, parsed.data);
    revalidatePath("/outreach");
    revalidatePath("/dashboard");
    return ok(result);
  } catch (error) {
    return toFailure(error, (e) => logger.error(event, { e: e as Error }));
  }
}

/** "Write email" on an Outreach job: best valid contact, one draft counted, AI draft. */
export async function createOutreachDraftAction(jobId: unknown): Promise<ActionResult<{ id: string }>> {
  return run("outreach.create_error", jobId, async (userId, id) => {
    enforceUserRateLimit("outreachDraft", userId);
    const result = await createOutreachDraft(userId, id);
    revalidatePath(`/jobs/${id}`);
    return result;
  });
}

export async function saveOutreachDraftAction(id: unknown, values: unknown): Promise<ActionResult<null>> {
  const parsed = draftEditsSchema.safeParse(values);
  if (!parsed.success) return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Check the email.");
  return run("outreach.save_error", id, async (userId, messageId) => {
    await saveOutreachDraft(userId, messageId, parsed.data);
    revalidatePath(`/outreach/${messageId}`);
    return null;
  });
}

/** Approve and schedule this one email (approve_outreach). Nothing is sent without this. */
export async function approveOutreachAction(
  id: unknown,
): Promise<ActionResult<{ scheduledFor: string | null }>> {
  return run("outreach.approve_error", id, async (userId, messageId) => {
    enforceUserRateLimit("outreachApprove", userId);
    const result = await approveOutreach(userId, messageId);
    revalidatePath(`/outreach/${messageId}`);
    return result;
  });
}

/** Back to draft to edit an approved email before sending starts. */
export async function unapproveOutreachAction(id: unknown): Promise<ActionResult<null>> {
  return run("outreach.unapprove_error", id, async (userId, messageId) => {
    await unapproveOutreach(userId, messageId);
    revalidatePath(`/outreach/${messageId}`);
    return null;
  });
}

/** Skip a draft, or cancel an approved email before it is sent. */
export async function retryOutreachAction(id: unknown): Promise<ActionResult<null>> {
  return run("outreach.retry_error", id, async (userId, messageId) => {
    await retryOutreach(userId, messageId);
    revalidatePath(`/outreach/${messageId}`);
    return null;
  });
}

export async function skipOutreachAction(id: unknown): Promise<ActionResult<null>> {
  return run("outreach.skip_error", id, async (userId, messageId) => {
    await skipOutreach(userId, messageId);
    revalidatePath(`/outreach/${messageId}`);
    return null;
  });
}

/** The user marks that the recipient replied: follow-ups in the thread are cancelled (T39). */
export async function markOutreachRepliedAction(id: unknown): Promise<ActionResult<null>> {
  return run("outreach.mark_replied_error", id, async (userId, messageId) => {
    await markOutreachReplied(userId, messageId);
    revalidatePath(`/outreach/${messageId}`);
    return null;
  });
}

/** The user marks that the email bounced: the address is never emailed again (T39). */
export async function markOutreachBouncedAction(id: unknown): Promise<ActionResult<null>> {
  return run("outreach.mark_bounced_error", id, async (userId, messageId) => {
    await markOutreachBounced(userId, messageId);
    revalidatePath(`/outreach/${messageId}`);
    return null;
  });
}

/** Settings: turn follow-up drafts on or off (T39). */
export async function setFollowupsEnabledAction(enabled: unknown): Promise<ActionResult<null>> {
  if (typeof enabled !== "boolean") return fail("VALIDATION", "Choose on or off.");
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
    const user = await getCurrentUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    await setFollowupsEnabled(user.id, enabled);
    revalidatePath("/settings");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("outreach.followups_setting_error", { e: e as Error }));
  }
}
