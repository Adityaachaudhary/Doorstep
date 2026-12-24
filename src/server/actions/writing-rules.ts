"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getCurrentUser } from "@/server/services/auth";
import {
  deleteWritingRule,
  saveWritingRule,
  setAttachResume,
  writingRuleSchema,
} from "@/server/services/writing-rules";

/** Writing rules and the resume attachment setting (T41). */

async function signedIn() {
  if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
  const user = await getCurrentUser();
  if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
  return user;
}

export async function saveWritingRuleAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = writingRuleSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Check the rule.");
  try {
    const user = await signedIn();
    if ("ok" in user) return user;
    await saveWritingRule(user.id, parsed.data);
    revalidatePath("/settings");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("rules.save_error", { e: e as Error }));
  }
}

export async function deleteWritingRuleAction(id: unknown): Promise<ActionResult<null>> {
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return fail("VALIDATION", "That rule could not be found.");
  try {
    const user = await signedIn();
    if ("ok" in user) return user;
    await deleteWritingRule(user.id, parsed.data);
    revalidatePath("/settings");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("rules.delete_error", { e: e as Error }));
  }
}

export async function setAttachResumeAction(enabled: unknown): Promise<ActionResult<null>> {
  const parsed = z.boolean().safeParse(enabled);
  if (!parsed.success) return fail("VALIDATION", "That setting could not be saved.");
  try {
    const user = await signedIn();
    if ("ok" in user) return user;
    await setAttachResume(user.id, parsed.data);
    revalidatePath("/settings");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("rules.attach_error", { e: e as Error }));
  }
}
