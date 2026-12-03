"use server";

import { revalidatePath } from "next/cache";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";

const schema = z.object({ jobId: z.string().uuid(), state: z.enum(["new", "saved", "hidden"]) });

/** Save, hide or restore a job in the user's own feed. RLS and column privileges allow only `state`. */
export async function setMatchStateAction(input: unknown): Promise<ActionResult<null>> {
  if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "That job could not be updated.");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");

  const { error } = await supabase
    .from("job_matches")
    .update({ state: parsed.data.state })
    .eq("user_id", user.id)
    .eq("job_id", parsed.data.jobId);
  if (error) {
    logger.error("jobs.set_state_failed", { code: error.code });
    return fail("INTERNAL", "We could not update that job. Please try again.");
  }
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  return ok(null);
}
