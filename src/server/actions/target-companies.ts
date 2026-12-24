"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { enforceUserRateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/server/services/auth";
import {
  addTargetCompanies,
  removeTargetCompany,
  type AddTargetsResult,
} from "@/server/services/target-companies";

/** The user's own target companies under Outreach (T40). */

async function signedIn() {
  if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
  const user = await getCurrentUser();
  if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
  return user;
}

const textSchema = z
  .string()
  .trim()
  .min(1, "Add at least one company.")
  .max(20_000, "That list is too long.");

export async function addTargetCompaniesAction(text: unknown): Promise<ActionResult<AddTargetsResult>> {
  const parsed = textSchema.safeParse(text);
  if (!parsed.success)
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Add at least one company.");
  try {
    const user = await signedIn();
    if ("ok" in user) return user;
    enforceUserRateLimit("targetCompanies", user.id);
    const result = await addTargetCompanies(user.id, parsed.data);
    revalidatePath("/jobs");
    return ok(result);
  } catch (error) {
    return toFailure(error, (e) => logger.error("targets.add_error", { e: e as Error }));
  }
}

export async function removeTargetCompanyAction(id: unknown): Promise<ActionResult<null>> {
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return fail("VALIDATION", "That company could not be found.");
  try {
    const user = await signedIn();
    if ("ok" in user) return user;
    await removeTargetCompany(user.id, parsed.data);
    revalidatePath("/jobs");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("targets.remove_error", { e: e as Error }));
  }
}
