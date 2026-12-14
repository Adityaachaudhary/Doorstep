// GENERATED from src/lib/applications/tailor.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { PREPARATION } from "./constants.ts";
import type { StructuredProfile } from "./profile-schema.ts";
import { dropNulls } from "./resume-structure.ts";

/**
 * Pure parts of tailoring (task T18): what the model sees, what it may return, and how its output is put
 * back onto the source resume. Facts the model must not change (employers, titles, dates, locations,
 * education, projects, certifications, contact details) always come from the source resume.
 */

const text = z.string().catch("");

/** The model's answer. Nulls are dropped first; bad fields fall back to empty values. */
export const tailorOutputSchema = z.preprocess(
  dropNulls,
  z.object({
    headline: text,
    summary: text,
    experience: z
      .array(z.object({ id: z.coerce.number().int(), bullets: z.array(z.string()).catch([]) }))
      .catch([]),
    skills: z.array(z.string()).catch([]),
    cover_letter: z.string().min(1),
  }),
);
export type TailorOutput = z.infer<typeof tailorOutputSchema>;

/** The candidate data sent to the model: no email, phone, location or links (rules.md section 8). */
export function candidateForPrompt(source: StructuredProfile): string {
  return JSON.stringify({
    headline: source.headline,
    summary: source.summary,
    experience: source.experience.map((e, id) => ({
      id,
      company: e.company,
      title: e.title,
      start: e.start,
      end: e.end,
      bullets: e.bullets,
    })),
    education: source.education,
    skills: source.skills,
    projects: source.projects.map((p) => ({ name: p.name, description: p.description })),
    certifications: source.certifications,
  });
}

const tidy = (value: string) => value.replace(/\s+/g, " ").trim();
const clip = (value: string, max: number) => (value.length <= max ? value : value.slice(0, max).trimEnd());
const key = (value: string) => tidy(value).toLowerCase();

export interface MergeResult {
  tailored: StructuredProfile;
  coverLetter: string;
  /** Skills the model returned that the candidate does not have; they are left out. */
  removedSkills: string[];
}

/**
 * The tailored resume: the source resume with the model's headline, summary, bullets and skill order.
 * A role the model skipped keeps its original bullets; ids the model made up are ignored.
 */
export function mergeTailoring(source: StructuredProfile, output: TailorOutput): MergeResult {
  const bulletsById = new Map<number, string[]>();
  for (const entry of output.experience) {
    if (entry.id < 0 || entry.id >= source.experience.length || bulletsById.has(entry.id)) continue;
    const bullets = entry.bullets.map((b) => clip(tidy(b), PREPARATION.maxBulletChars)).filter(Boolean);
    if (bullets.length > 0) bulletsById.set(entry.id, bullets.slice(0, 6));
  }

  const sourceSkills = new Map(source.skills.map((s) => [key(s), s]));
  const ordered: string[] = [];
  const removedSkills: string[] = [];
  for (const skill of output.skills.map(tidy).filter(Boolean)) {
    const match = sourceSkills.get(key(skill));
    if (!match) removedSkills.push(skill);
    else if (!ordered.includes(match)) ordered.push(match);
  }
  // Skills the model left out stay, after the ones it put first.
  for (const skill of source.skills) if (!ordered.includes(skill)) ordered.push(skill);

  const tailored: StructuredProfile = {
    ...source,
    headline: tidy(output.headline) || source.headline,
    summary: clip(output.summary.trim(), PREPARATION.maxSummaryChars) || source.summary,
    experience: source.experience.map((e, id) => ({ ...e, bullets: bulletsById.get(id) ?? e.bullets })),
    skills: ordered,
  };

  const coverLetter = clip(
    output.cover_letter
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    PREPARATION.maxCoverLetterChars,
  );
  return { tailored, coverLetter, removedSkills: [...new Set(removedSkills)] };
}
