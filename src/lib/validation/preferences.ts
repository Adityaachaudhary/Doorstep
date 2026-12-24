import { z } from "zod";
import { PREFERENCES } from "@/config/constants";
import { SPONSOR_COUNTRY_CODES } from "@/lib/sponsors/badge";
import { EXPERIENCE_LEVELS, JOB_TYPES, WORK_MODES } from "@/types/domain";

const MAX_PREFERENCE_TAGS = PREFERENCES.maxTags;
const MAX_TAG_LENGTH = PREFERENCES.maxTagLength;
const MAX_WORK_AUTHORIZATION_LENGTH = PREFERENCES.maxWorkAuthorizationLength;

const tagList = (label: string) =>
  z
    .array(
      z.string().trim().min(1).max(MAX_TAG_LENGTH, `Keep each ${label} under ${MAX_TAG_LENGTH} characters.`),
    )
    .min(1, `Add at least one ${label}.`)
    .max(MAX_PREFERENCE_TAGS, `Add up to ${MAX_PREFERENCE_TAGS} ${label}s.`);

export const preferencesSchema = z.object({
  targetRoles: tagList("role"),
  targetLocations: tagList("location"),
  /** Empty means any work mode (matching treats it that way). */
  workModes: z.array(z.enum(WORK_MODES as unknown as [string, ...string[]])).max(WORK_MODES.length),
  /** Empty means any job type. */
  jobTypes: z.array(z.enum(JOB_TYPES as unknown as [string, ...string[]])).max(JOB_TYPES.length),
  experienceLevel: z.enum(EXPERIENCE_LEVELS as unknown as [string, ...string[]], {
    error: "Choose your experience level.",
  }),
  /** Optional and sensitive. Blank means not provided, and clears a saved value. */
  workAuthorization: z
    .string()
    .trim()
    .max(MAX_WORK_AUTHORIZATION_LENGTH, `Keep this under ${MAX_WORK_AUTHORIZATION_LENGTH} characters.`),
  /** Optional: countries where the user needs a visa sponsor (T43). Missing or empty means none. */
  needsSponsorship: z
    .array(z.enum(SPONSOR_COUNTRY_CODES as unknown as [string, ...string[]]))
    .max(SPONSOR_COUNTRY_CODES.length)
    .optional(),
});

export type PreferencesInput = z.infer<typeof preferencesSchema>;

/** Drops repeats that differ only in case or spacing, keeping the first spelling. */
export function uniqueTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const clean = tag.trim().replace(/\s+/g, " ");
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}
