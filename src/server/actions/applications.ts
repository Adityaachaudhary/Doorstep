"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { startApplication } from "@/server/services/applications";
import { getCurrentUser } from "@/server/services/auth";

const jobIdSchema = z.string().uuid();

/**
 * "Prepare application" on an Apply directly job (task T18): counts one tailored application against the
 * plan and queues the preparation (status preparing). Never submits anything to an employer.
 */
export async function prepareApplicationAction(jobId: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
    const user = await getCurrentUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const parsed = jobIdSchema.safeParse(jobId);
    if (!parsed.success) return fail("VALIDATION", "That job could not be found.");

    const result = await startApplication(user.id, parsed.data);
    revalidatePath(`/jobs/${parsed.data}`);
    revalidatePath("/applications");
    revalidatePath("/dashboard");
    return ok(result);
  } catch (error) {
    return toFailure(error, (e) => logger.error("applications.prepare_error", { e: e as Error }));
  }
}
