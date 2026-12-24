import { z } from "zod";
import type { ExperienceLevel, WorkMode } from "@/types/domain";

/**
 * The public /start quiz (task T42, D-069): five questions, answered before sign-up. The answers pick up to 10
 * shared jobs (preview_matches, no AI) and are kept in a cookie that fills onboarding step 1 after sign-up.
 */

export const PREVIEW_LEVELS = ["student", "entry", "mid", "senior"] as const;
export const PREVIEW_REMOTE = ["yes", "no", "any"] as const;
export const PREVIEW_REGIONS = ["india", "abroad", "any"] as const;

const oneLine = (max: number) =>
  z
    .string()
    .transform((v) =>
      v
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .pipe(z.string().max(max, `Keep it under ${max} characters.`));

export const previewAnswersSchema = z.object({
  role: oneLine(80).pipe(z.string().min(2, "Enter the role you want, for example Data Analyst.")),
  level: z.enum(PREVIEW_LEVELS, { message: "Choose your experience level." }),
  location: oneLine(80).default(""),
  remote: z.enum(PREVIEW_REMOTE, { message: "Choose an option." }),
  region: z.enum(PREVIEW_REGIONS, { message: "Choose an option." }),
});

export type PreviewAnswers = z.infer<typeof previewAnswersSchema>;

export interface PreviewJob {
  title: string;
  company: string;
  location: string | null;
  workMode: WorkMode | null;
  level: ExperienceLevel | null;
  postedAt: string | null;
}

export const PREVIEW_LABELS = {
  level: {
    student: "Student",
    entry: "Entry level (0 to 2 years)",
    mid: "Mid level (2 to 6 years)",
    senior: "Senior (6+ years)",
  },
  remote: { yes: "Remote only", no: "Office or hybrid", any: "Either" },
  region: { india: "In India", abroad: "Outside India", any: "Either" },
} as const;

/** Cookie value: base64url of the JSON answers. Decoding validates again, so a changed cookie is ignored. */
export function encodeAnswers(answers: PreviewAnswers): string {
  const bytes = new TextEncoder().encode(JSON.stringify(answers));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeAnswers(value: string | undefined | null): PreviewAnswers | null {
  if (!value || value.length > 2000) return null;
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    const json = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    const parsed = previewAnswersSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** What the quiz fills into onboarding step 1. The user still reviews and saves it. */
export function answersToPreferences(answers: PreviewAnswers): {
  targetRoles: string[];
  targetLocations: string[];
  workModes: WorkMode[];
  experienceLevel: ExperienceLevel;
} {
  const locations: string[] = [];
  if (answers.location) locations.push(answers.location);
  if (answers.region === "india" && !/india/i.test(answers.location)) locations.push("India");
  if (answers.remote !== "no") locations.push("Remote");
  const workModes: WorkMode[] =
    answers.remote === "yes" ? ["remote"] : answers.remote === "no" ? ["hybrid", "onsite"] : [];
  return {
    targetRoles: [answers.role],
    targetLocations: [...new Set(locations)],
    workModes,
    experienceLevel: answers.level,
  };
}
