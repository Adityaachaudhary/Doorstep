// GENERATED from src/lib/matching/search-profile.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { JOB_SEARCH } from "./constants.ts";
import type { StructuredProfile } from "./profile-schema.ts";
import type { JobSearchQuery } from "./types.ts";
import type { ExperienceLevel, JobType, WorkMode } from "./domain.ts";

export interface Preferences {
  targetRoles: string[];
  targetLocations: string[];
  workModes: WorkMode[];
  jobTypes: JobType[];
  experienceLevel: ExperienceLevel | null;
}

export interface SearchProfile {
  titles: string[];
  skills: string[];
  keywords: string[];
  locations: string[];
  seniority: ExperienceLevel | null;
  queries: JobSearchQuery[];
}

export interface ProfileConflict {
  field: "current_title" | "location" | "name";
  resumeValue: string;
  linkedinValue: string;
}

const unique = (values: string[]) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values.map((v) => v.trim()).filter(Boolean)) {
    const key = value.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(value);
    }
  }
  return out;
};

function recentTitles(profile: StructuredProfile | null, limit = 3): string[] {
  return (profile?.experience ?? [])
    .map((e) => e.title)
    .filter(Boolean)
    .slice(0, limit);
}

/** Rough years of experience from the earliest start year to now. Returns null when dates are missing. */
export function estimateYears(profile: StructuredProfile | null, now = new Date()): number | null {
  const years = (profile?.experience ?? [])
    .map((e) => Number(e.start.match(/(19|20)\d{2}/)?.[0]))
    .filter((y) => Number.isFinite(y) && y > 1970);
  if (years.length === 0) return null;
  return Math.max(0, now.getFullYear() - Math.min(...years));
}

export function inferSeniority(years: number | null): ExperienceLevel | null {
  if (years === null) return null;
  if (years < 1) return "entry";
  if (years < 4) return "mid";
  return "senior";
}

/**
 * Builds the search profile from preferences and the merged candidate profile (resume + LinkedIn data with
 * the user's conflict answers, see `mergeProfiles`). Docs: Architecture 5.2, DATABASE 3.1.
 */
export function buildSearchProfile(input: {
  preferences: Preferences;
  profile: StructuredProfile | null;
  now?: Date;
}): SearchProfile {
  const { preferences, profile } = input;
  const titles = unique([...preferences.targetRoles, ...recentTitles(profile)]).slice(0, 8);
  const skills = unique(profile?.skills ?? []).slice(0, 40);
  const locations = unique(preferences.targetLocations);
  const seniority =
    preferences.experienceLevel ?? inferSeniority(estimateYears(profile, input.now ?? new Date()));

  const queries: JobSearchQuery[] = titles.slice(0, 5).map((title) => ({
    keywords: [title],
    locations,
    workModes: preferences.workModes.length ? preferences.workModes : undefined,
    jobTypes: preferences.jobTypes.length ? preferences.jobTypes : undefined,
  }));
  if (skills.length >= 2) {
    queries.push({ keywords: skills.slice(0, 2), locations });
  }

  const keywords = unique([...titles.flatMap((t) => t.split(/\s+/)), ...skills.slice(0, 15)]).slice(0, 40);
  return {
    titles,
    skills,
    keywords,
    locations,
    seniority,
    queries: queries.slice(0, JOB_SEARCH.maxQueriesPerRun),
  };
}

/** Fields where the resume and LinkedIn disagree, for the user to resolve (onboarding step 4). */
export function findProfileConflicts(
  resume: StructuredProfile | null,
  linkedin: StructuredProfile | null,
): ProfileConflict[] {
  if (!resume || !linkedin) return [];
  const conflicts: ProfileConflict[] = [];
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

  const resumeTitle = resume.experience[0]?.title ?? "";
  const linkedinTitle = linkedin.experience[0]?.title ?? "";
  if (resumeTitle && linkedinTitle && !same(resumeTitle, linkedinTitle)) {
    conflicts.push({ field: "current_title", resumeValue: resumeTitle, linkedinValue: linkedinTitle });
  }
  if (
    resume.contact.location &&
    linkedin.contact.location &&
    !same(resume.contact.location, linkedin.contact.location)
  ) {
    conflicts.push({
      field: "location",
      resumeValue: resume.contact.location,
      linkedinValue: linkedin.contact.location,
    });
  }
  if (resume.contact.name && linkedin.contact.name && !same(resume.contact.name, linkedin.contact.name)) {
    conflicts.push({ field: "name", resumeValue: resume.contact.name, linkedinValue: linkedin.contact.name });
  }
  return conflicts;
}
