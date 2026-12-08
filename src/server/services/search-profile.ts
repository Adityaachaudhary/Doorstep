import "server-only";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import { isEmptyProfile } from "@/lib/documents/resume-structure";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  mergeProfiles,
  toProfileChoices,
  unresolvedConflicts,
  type ProfileChoices,
} from "@/lib/matching/merge";
import {
  buildSearchProfile,
  findProfileConflicts,
  type Preferences,
  type ProfileConflict,
  type SearchProfile,
} from "@/lib/matching/search-profile";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getLinkedInProfile } from "./linkedin";
import { getResumeDetails } from "./resume-parsing";

/**
 * Merged candidate profile and search profile (task T10, onboarding step 4). `search_profile` and
 * `profile_choices` are written with the service-role client (users have no update grant on them), always
 * filtered by the signed-in user's id.
 */

export interface MergeReview {
  preferences: Preferences;
  resume: StructuredProfile | null;
  linkedin: StructuredProfile | null;
  conflicts: ProfileConflict[];
  choices: ProfileChoices;
  merged: StructuredProfile | null;
  searchProfile: SearchProfile;
  /** The user has confirmed step 4 at least once. */
  confirmed: boolean;
}

interface PreferencesRow {
  target_roles: string[];
  target_locations: string[];
  work_modes: Preferences["workModes"];
  job_types: Preferences["jobTypes"];
  experience_level: Preferences["experienceLevel"];
  profile_choices: unknown;
  search_profile_updated_at: string | null;
}

async function loadInputs(userId: string) {
  const supabase = await createClient();
  const [prefs, resume, linkedin] = await Promise.all([
    supabase
      .from("candidate_profiles")
      .select(
        "target_roles,target_locations,work_modes,job_types,experience_level,profile_choices,search_profile_updated_at",
      )
      .eq("user_id", userId)
      .maybeSingle(),
    getResumeDetails(userId),
    getLinkedInProfile(userId),
  ]);
  if (prefs.error || !prefs.data) {
    logger.error("search_profile.load_failed", { code: prefs.error?.code });
    throw new AppError("INTERNAL", "Your profile could not be loaded. Try again in a moment.");
  }
  const row = prefs.data as PreferencesRow;
  const resumeProfile = resume && !isEmptyProfile(resume.profile) ? resume.profile : null;
  return {
    preferences: {
      targetRoles: row.target_roles,
      targetLocations: row.target_locations,
      workModes: row.work_modes,
      jobTypes: row.job_types,
      experienceLevel: row.experience_level,
    } satisfies Preferences,
    resume: resumeProfile,
    linkedin,
    choices: toProfileChoices(row.profile_choices),
    confirmed: Boolean(row.search_profile_updated_at),
  };
}

function compute(
  inputs: Awaited<ReturnType<typeof loadInputs>>,
  choices: ProfileChoices,
): Omit<MergeReview, "confirmed"> {
  const conflicts = findProfileConflicts(inputs.resume, inputs.linkedin);
  const merged = mergeProfiles(inputs.resume, inputs.linkedin, choices);
  return {
    preferences: inputs.preferences,
    resume: inputs.resume,
    linkedin: inputs.linkedin,
    conflicts,
    choices,
    merged,
    searchProfile: buildSearchProfile({ preferences: inputs.preferences, profile: merged }),
  };
}

export async function getMergeReview(userId: string): Promise<MergeReview> {
  const inputs = await loadInputs(userId);
  return { ...compute(inputs, inputs.choices), confirmed: inputs.confirmed };
}

async function writeSearchProfile(userId: string, searchProfile: SearchProfile, choices: ProfileChoices) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("candidate_profiles")
    .update({
      search_profile: searchProfile,
      profile_choices: choices,
      search_profile_updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .select("user_id");
  if (error || !data?.length) {
    logger.error("search_profile.save_failed", { code: error?.code });
    throw new AppError("INTERNAL", "Your profile was not saved. Try again in a moment.");
  }
}

/** Step 4 "Confirm": every conflict must be answered; then the search profile is saved. */
export async function confirmSearchProfile(userId: string, choices: ProfileChoices): Promise<void> {
  const inputs = await loadInputs(userId);
  if (!inputs.resume && !inputs.linkedin) {
    throw new AppError("VALIDATION", "Add your resume or LinkedIn information first.");
  }
  const review = compute(inputs, choices);
  if (unresolvedConflicts(review.conflicts, choices).length > 0) {
    throw new AppError("VALIDATION", "Choose which value to use for each difference.");
  }
  await writeSearchProfile(userId, review.searchProfile, choices);
  logger.info("search_profile.confirmed", {
    titles: review.searchProfile.titles.length,
    skills: review.searchProfile.skills.length,
    queries: review.searchProfile.queries.length,
  });
}

/**
 * Regenerates the saved search profile after preferences, resume or LinkedIn data change. Only once the
 * user has confirmed step 4; before that, step 4 builds it. Unanswered new conflicts use the resume value
 * until the user answers them on the review screen. Never throws: the change that triggered it is saved.
 */
export async function refreshSearchProfile(userId: string): Promise<void> {
  try {
    const inputs = await loadInputs(userId);
    if (!inputs.confirmed) return;
    const review = compute(inputs, inputs.choices);
    await writeSearchProfile(userId, review.searchProfile, inputs.choices);
    logger.info("search_profile.refreshed", { titles: review.searchProfile.titles.length });
  } catch (error) {
    logger.error("search_profile.refresh_failed", { e: error as Error });
  }
}
