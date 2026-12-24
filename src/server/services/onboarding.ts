import { logger } from "@/lib/logger";
import { getOnboardingStatus, type OnboardingStatus } from "@/lib/onboarding";
import { createClient } from "@/lib/supabase/server";
import type { CandidateProfile } from "@/types/domain";

export interface OnboardingData {
  profile: CandidateProfile | null;
  status: OnboardingStatus;
}

/**
 * The candidate profile plus onboarding progress, for the onboarding page and the dashboard checklist.
 * RLS limits every query to the signed-in user; the explicit user filter is a second guard.
 */
export async function getOnboardingData(userId: string): Promise<OnboardingData> {
  const supabase = await createClient();
  const [profileResult, resumes, linkedin, runs] = await Promise.all([
    supabase
      .from("candidate_profiles")
      .select(
        "user_id,target_roles,target_locations,work_modes,job_types,experience_level,work_authorization,needs_sponsorship,linkedin_url,search_profile,search_profile_updated_at,daily_send_cap",
      )
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("resumes").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("linkedin_imports").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase
      .from("job_search_runs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "completed"),
  ]);

  const failed = [profileResult, resumes, linkedin, runs].find((r) => r.error);
  if (failed?.error) {
    logger.error("onboarding.load_failed", { code: failed.error.code });
    // The page's error boundary offers a retry; guessing progress from partial data would mislead.
    throw new Error("Onboarding data could not be loaded.");
  }

  const row = profileResult.data as (CandidateProfile & { search_profile_updated_at: string | null }) | null;
  const status = getOnboardingStatus({
    preferences: row
      ? {
          targetRoles: row.target_roles,
          targetLocations: row.target_locations,
          experienceLevel: row.experience_level,
        }
      : null,
    resumeCount: resumes.count ?? 0,
    linkedinCount: linkedin.count ?? 0,
    searchProfileReady: Boolean(row?.search_profile_updated_at),
    completedSearchRuns: runs.count ?? 0,
  });

  return { profile: row, status };
}
