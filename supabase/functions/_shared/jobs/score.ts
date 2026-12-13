// GENERATED from src/lib/matching/score.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { JOB_SEARCH, MATCH_WEIGHTS } from "./constants.ts";
import type { ExperienceLevel } from "./domain.ts";
import type { Preferences, SearchProfile } from "./search-profile.ts";

export interface ScorableJob {
  title: string;
  description: string;
  location?: string | null;
  workMode?: string | null;
  jobType?: string | null;
  experienceLevel?: string | null;
  postedAt?: Date | null;
}

export interface ScoreResult {
  score: number; // 0 to 100
  reasons: string[];
}

/** Highest score for a job whose title shares no word with the target titles: below the feed minimum. */
export const NO_TITLE_MATCH_CAP = JOB_SEARCH.minMatchScore - 1;

const STOP = new Set(["and", "the", "for", "with", "of", "a", "an", "in", "at", "to", "or"]);
const tokens = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));

function titleSimilarity(jobTitle: string, profileTitle: string): number {
  const a = new Set(tokens(jobTitle));
  const b = new Set(tokens(profileTitle));
  if (a.size === 0 || b.size === 0) return 0;
  if (jobTitle.toLowerCase().includes(profileTitle.toLowerCase())) return 1;
  let overlap = 0;
  for (const t of b) if (a.has(t)) overlap++;
  return overlap / b.size;
}

const LEVEL_ORDER: ExperienceLevel[] = ["student", "entry", "mid", "senior"];

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word skill match: "Go" matches "Go" and "Go," but not "good"; "C++" and "Node.js" work too. */
export function mentionsSkill(haystack: string, skill: string): boolean {
  const needle = skill.trim().toLowerCase();
  if (!needle) return false;
  return new RegExp(`(?<![a-z0-9])${escapeRegExp(needle)}(?![a-z0-9])`).test(haystack);
}

function recencyFactor(postedAt: Date | null | undefined, now: Date): number {
  if (!postedAt) return 0.3;
  const days = (now.getTime() - postedAt.getTime()) / 86_400_000;
  if (days <= 3) return 1;
  if (days <= 7) return 0.8;
  if (days <= 14) return 0.6;
  if (days <= 30) return 0.3;
  return 0.1;
}

/** Deterministic relevance score (docs/Architecture.md section 5.4). Weights live in config/constants.ts. */
export function scoreJob(
  job: ScorableJob,
  profile: SearchProfile,
  preferences: Preferences,
  now: Date = new Date(),
): ScoreResult {
  const reasons: string[] = [];
  const W = MATCH_WEIGHTS;

  // Title
  const titleBest = profile.titles.reduce((best, t) => Math.max(best, titleSimilarity(job.title, t)), 0);
  if (titleBest >= 0.5) reasons.push("Title matches your target roles");

  // Skills
  const haystack = `${job.title} ${job.description}`.toLowerCase();
  const topSkills = profile.skills.slice(0, 12);
  const matchedSkills = topSkills.filter((s) => mentionsSkill(haystack, s));
  const skillFactor =
    topSkills.length === 0 ? 0 : Math.min(1, matchedSkills.length / Math.min(topSkills.length, 6));
  if (matchedSkills.length > 0) reasons.push(`Skills matched: ${matchedSkills.slice(0, 4).join(", ")}`);

  // Location
  const locations = preferences.targetLocations.map((l) => l.toLowerCase());
  const wantsRemote = locations.includes("remote") || preferences.workModes.includes("remote");
  let locationFactor: number;
  if (locations.length === 0 && preferences.workModes.length === 0) locationFactor = 0.5;
  else if (job.workMode === "remote" && wantsRemote) locationFactor = 1;
  else if (job.location && locations.some((l) => l !== "remote" && job.location!.toLowerCase().includes(l)))
    locationFactor = 1;
  else locationFactor = 0;
  if (locationFactor === 1) reasons.push("Location fits your preferences");

  // Work mode
  let workModeFactor = 0.5;
  if (preferences.workModes.length > 0 && job.workMode) {
    workModeFactor = (preferences.workModes as string[]).includes(job.workMode) ? 1 : 0;
  }

  // Job type
  let jobTypeFactor = 0.5;
  if (preferences.jobTypes.length > 0 && job.jobType) {
    jobTypeFactor = (preferences.jobTypes as string[]).includes(job.jobType) ? 1 : 0;
  }

  // Experience level
  let experienceFactor = 0.5;
  const wanted = profile.seniority ?? preferences.experienceLevel;
  if (wanted && job.experienceLevel) {
    const distance = Math.abs(
      LEVEL_ORDER.indexOf(wanted) - LEVEL_ORDER.indexOf(job.experienceLevel as ExperienceLevel),
    );
    experienceFactor = distance === 0 ? 1 : distance === 1 ? 0.5 : 0;
    if (distance === 0) reasons.push("Experience level fits");
  }

  const recency = recencyFactor(job.postedAt, now);

  const total =
    titleBest * W.title +
    skillFactor * W.skills +
    locationFactor * W.location +
    workModeFactor * W.workMode +
    jobTypeFactor * W.jobType +
    experienceFactor * W.experience +
    recency * W.recency;

  // A job whose title shares no word with any target title is not a match, however well the rest fits
  // (for example a remote recruiter role for someone looking for engineering roles).
  const capped = titleBest > 0 || profile.titles.length === 0 ? total : Math.min(total, NO_TITLE_MATCH_CAP);
  return { score: Math.round(Math.max(0, Math.min(100, capped))), reasons };
}
