"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { enforceUserRateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/server/services/auth";
import { setLeadState } from "@/server/services/leads";
import { createLeadOutreachDraft } from "@/server/services/outreach";

/**
 * Company lead actions (T37). "Write email" drafts an email to the lead's best free contact; nothing is sent
 * until the user approves that email, exactly as for a job.
 */

const idSchema = z.string().uuid();

async function signedIn() {
  if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
  const user = await getCurrentUser();
  if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
  return user;
}

export async function createLeadOutreachDraftAction(leadId: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = idSchema.safeParse(leadId);
  if (!parsed.success) return fail("VALIDATION", "That company could not be found.");
  try {
    const user = await signedIn();
    if ("ok" in user) return user;
    enforceUserRateLimit("outreachDraft", user.id);
    const result = await createLeadOutreachDraft(user.id, parsed.data);
    revalidatePath("/jobs");
    revalidatePath("/outreach");
    revalidatePath("/dashboard");
    return ok(result);
  } catch (error) {
    return toFailure(error, (e) => logger.error("leads.draft_error", { e: e as Error }));
  }
}

const stateSchema = z.object({ leadId: z.string().uuid(), state: z.enum(["new", "saved", "hidden"]) });

export async function setLeadStateAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = stateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "That company could not be updated.");
  try {
    const user = await signedIn();
    if ("ok" in user) return user;
    await setLeadState(user.id, parsed.data.leadId, parsed.data.state);
    revalidatePath("/jobs");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("leads.state_error", { e: e as Error }));
  }
}
