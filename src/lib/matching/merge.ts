import { z } from "zod";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import { cleanProfile } from "@/lib/documents/resume-structure";
import type { ProfileConflict } from "./search-profile";

/**
 * Merged candidate profile (task T10, Architecture 5.2): resume + LinkedIn data, with the user's answers to
 * conflicts. Pure and recomputed on demand, so it always reflects the latest resume and LinkedIn data.
 */

export const CONFLICT_FIELDS = ["current_title", "location", "name"] as const;
export type ConflictField = (typeof CONFLICT_FIELDS)[number];
export type ConflictChoice = "resume" | "linkedin";

export const profileChoicesSchema = z
  .object({
    current_title: z.enum(["resume", "linkedin"]).optional(),
    location: z.enum(["resume", "linkedin"]).optional(),
    name: z.enum(["resume", "linkedin"]).optional(),
  })
  .strict();
export type ProfileChoices = z.infer<typeof profileChoicesSchema>;

/** Stored choices, tolerating anything unexpected in the database. */
export function toProfileChoices(value: unknown): ProfileChoices {
  const parsed = profileChoicesSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : {};
}

const key = (...parts: string[]) =>
  parts
    .map((p) =>
      p
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim(),
    )
    .join("|");

function unionBy<T>(first: T[], second: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set(first.map(keyOf));
  return [...first, ...second.filter((item) => !seen.has(keyOf(item)))];
}

export function mergeProfiles(
  resume: StructuredProfile | null,
  linkedin: StructuredProfile | null,
  choices: ProfileChoices = {},
): StructuredProfile | null {
  if (!resume && !linkedin) return null;
  if (!resume) return cleanProfile(linkedin!);
  if (!linkedin) return cleanProfile(resume);

  const pick = (field: ConflictField, fromResume: string, fromLinkedin: string) =>
    choices[field] === "linkedin" ? fromLinkedin || fromResume : fromResume || fromLinkedin;

  // The chosen current role goes first, so titles and seniority follow the user's answer.
  const titleFromLinkedin = choices.current_title === "linkedin";
  const [primary, secondary] = titleFromLinkedin ? [linkedin, resume] : [resume, linkedin];
  const experience = unionBy(primary.experience, secondary.experience, (e) => key(e.company, e.title));

  return cleanProfile({
    contact: {
      name: pick("name", resume.contact.name, linkedin.contact.name),
      location: pick("location", resume.contact.location, linkedin.contact.location),
      email: resume.contact.email || linkedin.contact.email,
      phone: resume.contact.phone || linkedin.contact.phone,
      links: [...resume.contact.links, ...linkedin.contact.links],
    },
    headline: primary.headline || secondary.headline,
    summary: resume.summary || linkedin.summary,
    experience,
    education: unionBy(resume.education, linkedin.education, (e) => key(e.institution, e.degree)),
    skills: [...resume.skills, ...linkedin.skills],
    projects: unionBy(resume.projects, linkedin.projects, (p) => key(p.name)),
    certifications: [...resume.certifications, ...linkedin.certifications],
  });
}

/** Conflicts the user has not answered yet. */
export function unresolvedConflicts(
  conflicts: ProfileConflict[],
  choices: ProfileChoices,
): ProfileConflict[] {
  return conflicts.filter((c) => !choices[c.field]);
}
