"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { PREVIEW } from "@/config/constants";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import { preferencesSchema, uniqueTags } from "@/lib/validation/preferences";
import { refreshSearchProfile } from "@/server/services/search-profile";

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
    const { data, error } = await supabase
      .from("candidate_profiles")
      .update({
        target_roles: uniqueTags(v.targetRoles),
        target_locations: uniqueTags(v.targetLocations),
        work_modes: [...new Set(v.workModes)],
        job_types: [...new Set(v.jobTypes)],
        experience_level: v.experienceLevel,
        // Blank clears a saved value: this field is optional and sensitive.
        work_authorization: v.workAuthorization ? v.workAuthorization : null,
        needs_sponsorship: [...new Set(v.needsSponsorship ?? [])],
      })
      .eq("user_id", user.id)
      .select("user_id");
    if (error) {
      logger.error("profile.save_preferences_failed", { code: error.code });
      return fail("INTERNAL", "Your preferences were not saved. Try again in a moment.");
    }
    // The sign-up trigger creates this row; zero updated rows means it is missing, not that the save worked.
    if (!data || data.length === 0) {
      logger.error("profile.save_preferences_no_row", { userId: user.id });
      return fail("NOT_FOUND", "Your profile could not be found. Log out, log in again, and retry.");
    }

    // The /start quiz answers (T42) have done their job once preferences are saved.
    (await cookies()).delete(PREVIEW.cookieName);
    // Preferences feed the search profile, so a confirmed one is rebuilt (task T10).
    await refreshSearchProfile(user.id);
    revalidatePath("/onboarding");
    revalidatePath("/profile");
    revalidatePath("/dashboard");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("profile.save_preferences_error", { e: e as Error }));
  }
}
