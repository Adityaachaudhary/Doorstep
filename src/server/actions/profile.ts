"use server";

import { revalidatePath } from "next/cache";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import { preferencesSchema } from "@/lib/validation/preferences";

/** Onboarding step 1 (task T07). RLS limits the update to the signed-in user's own row. */
export async function savePreferencesAction(input: unknown): Promise<ActionResult<null>> {
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
    const parsed = preferencesSchema.safeParse(input);
    if (!parsed.success) {
      return fail("VALIDATION", "Check the highlighted fields.", parsed.error.flatten().fieldErrors);
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");

    const v = parsed.data;
    const { error } = await supabase
      .from("candidate_profiles")
      .update({
        target_roles: v.targetRoles,
        target_locations: v.targetLocations,
        work_modes: v.workModes,
        job_types: v.jobTypes,
        experience_level: v.experienceLevel,
        work_authorization: v.workAuthorization ? v.workAuthorization : null,
      })
      .eq("user_id", user.id);
    if (error) {
      logger.error("profile.save_preferences_failed", { code: error.code });
      return fail("INTERNAL", "We could not save your preferences. Please try again.");
    }

    revalidatePath("/onboarding");
    revalidatePath("/profile");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("profile.save_preferences_error", { e: e as Error }));
  }
}
