"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { runAtsCheck, type AtsResult } from "@/server/services/ats";
import { getCurrentUser } from "@/server/services/auth";

const inputSchema = z.object({ jobId: z.string().uuid().nullable().optional() }).strict();

/** Profile > ATS check: score the stored resume, optionally against a job from the user's feed. */
export async function runAtsCheckAction(input: unknown): Promise<ActionResult<AtsResult>> {
  try {
    if (!isSupabaseConfigured()) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const user = await getCurrentUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const parsed = inputSchema.safeParse(input ?? {});
    if (!parsed.success) return fail("VALIDATION", "Choose a job from the list, or check without one.");
    const result = await runAtsCheck(user.id, { jobId: parsed.data.jobId ?? null });
    revalidatePath("/profile");
    return ok(result);
  } catch (error) {
    return toFailure(error, (e) => logger.error("ats.check_error", { e: e as Error }));
  }
}
