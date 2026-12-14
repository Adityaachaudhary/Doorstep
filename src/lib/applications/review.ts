import { z } from "zod";
import { PREPARATION } from "@/config/constants";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import { toStructuredProfile } from "@/lib/documents/resume-structure";
import type { PreparedApplication } from "./prepare";
import { numbersOf, wordsOf, type AiFlag, type AiFlags } from "./validate";

/**
 * Review screen logic (task T19, appflow.md 9.3). Pure, so the server and the tests share it.
 * - Flags: a number or name the AI added must be resolved (the user edits it away) or dismissed before
 *   approval; the database refuses approval while one is open (migration 0019). A skill flag only says the
 *   AI suggested a skill the user does not have, which was already left out, so it never blocks.
 * - Edits are the user's own words: saving never adds flags, it only clears the ones whose text is gone.
 * - Regenerating a section replaces that section's text and its flags.
 */

export type DirectApplicationStatus =
  "preparing" | "ready_for_review" | "approved" | "applied" | "failed" | "cancelled";

export const APPLICATION_STATUS_FILTERS = [
  "preparing",
  "ready_for_review",
  "approved",
  "applied",
  "failed",
  "cancelled",
] as const satisfies readonly DirectApplicationStatus[];

export function parseStatusFilter(value: unknown): DirectApplicationStatus | null {
  return typeof value === "string" && (APPLICATION_STATUS_FILTERS as readonly string[]).includes(value)
    ? (value as DirectApplicationStatus)
    : null;
}

export interface ReviewFlag extends AiFlag {
  dismissed?: boolean;
}

export interface ReviewFlags {
  version: 1;
  items: ReviewFlag[];
}

const flagSchema = z.object({
  section: z.string(),
  kind: z.enum(["number", "name", "skill"]),
  value: z.string(),
  dismissed: z.boolean().optional(),
});

/** ai_flags as stored; anything unreadable is dropped rather than shown. */
export function parseFlags(raw: unknown): ReviewFlags {
  const items = (raw && typeof raw === "object" ? (raw as { items?: unknown }).items : undefined) ?? [];
  if (!Array.isArray(items)) return { version: 1, items: [] };
  return {
    version: 1,
    items: items.flatMap((item) => {
      const parsed = flagSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
  };
}

export const isOpenFlag = (flag: ReviewFlag) => flag.kind !== "skill" && !flag.dismissed;
export const openFlagCount = (flags: ReviewFlags) => flags.items.filter(isOpenFlag).length;

/** The text of one flagged section. */
export function sectionText(section: string, tailored: StructuredProfile, coverLetter: string): string {
  if (section === "headline") return tailored.headline;
  if (section === "summary") return tailored.summary;
  if (section === "cover_letter") return coverLetter;
  if (section === "skills") return tailored.skills.join("\n");
  const role = /^experience\.(\d+)$/.exec(section);
  if (role) return tailored.experience[Number(role[1])]?.bullets.join("\n") ?? "";
  return "";
}

/** Whether the flagged number or name is still in its section. */
export function flagStillPresent(flag: AiFlag, text: string): boolean {
  if (flag.kind === "number") {
    const wanted = numbersOf(flag.value);
    const have = numbersOf(text);
    return [...wanted].some((n) => have.has(n));
  }
  const parts = [...wordsOf(flag.value)];
  if (parts.length === 0) return false;
  const have = wordsOf(text);
  return parts.every((p) => have.has(p));
}

/** After the user's edits: flags whose text is gone are resolved and removed; no new flags are added. */
export function refreshFlags(
  flags: ReviewFlags,
  tailored: StructuredProfile,
  coverLetter: string,
): ReviewFlags {
  return {
    version: 1,
    items: flags.items.filter(
      (f) => f.kind === "skill" || flagStillPresent(f, sectionText(f.section, tailored, coverLetter)),
    ),
  };
}

export function dismissFlag(flags: ReviewFlags, index: number): ReviewFlags {
  return {
    version: 1,
    items: flags.items.map((f, i) => (i === index && f.kind !== "skill" ? { ...f, dismissed: true } : f)),
  };
}

export function sectionLabel(section: string, tailored: StructuredProfile): string {
  if (section === "headline") return "Headline";
  if (section === "summary") return "Summary";
  if (section === "cover_letter") return "Cover letter";
  if (section === "skills") return "Skills";
  const role = /^experience\.(\d+)$/.exec(section);
  const entry = role ? tailored.experience[Number(role[1])] : undefined;
  if (!entry) return "Experience";
  const name = [entry.title, entry.company].filter(Boolean).join(" at ");
  return name ? `Experience: ${name}` : "Experience";
}

/** Plain-language text for one flag (appflow.md 9.3). */
export function describeFlag(flag: AiFlag): string {
  const resumeOnly = flag.section === "headline" || flag.section.startsWith("experience.");
  const where = resumeOnly ? "your resume" : "your resume or the job posting";
  if (flag.kind === "number") return `The number "${flag.value}" is not in ${where}.`;
  if (flag.kind === "name") return `"${flag.value}" is not in ${where}.`;
  return `The AI suggested the skill "${flag.value}", which is not in your resume, so it was left out.`;
}

const tidy = (value: string) => value.replace(/\s+/g, " ").trim();

export interface AiChanges {
  headline: boolean;
  summary: boolean;
  /** Per role, per bullet: true when the bullet is not one of the original bullets of that role. */
  bullets: boolean[][];
  skillsReordered: boolean;
}

/** What the AI changed compared with the resume the application was prepared from. */
export function aiChanges(original: StructuredProfile, tailored: StructuredProfile): AiChanges {
  return {
    headline: tidy(original.headline) !== tidy(tailored.headline),
    summary: tidy(original.summary) !== tidy(tailored.summary),
    bullets: tailored.experience.map((role, i) => {
      const before = new Set((original.experience[i]?.bullets ?? []).map(tidy));
      return role.bullets.map((b) => !before.has(tidy(b)));
    }),
    skillsReordered:
      original.skills.length > 0 &&
      original.skills.map(tidy).join("|") !== tailored.skills.map(tidy).join("|"),
  };
}

/** What the user may edit on the review screen. Companies, titles, dates and contact details stay fixed. */
export const reviewEditsSchema = z.object({
  headline: z.string().trim().max(200, "Keep the headline under 200 characters."),
  summary: z
    .string()
    .trim()
    .max(PREPARATION.maxSummaryChars, `Keep the summary under ${PREPARATION.maxSummaryChars} characters.`),
  experience: z
    .array(
      z
        .array(
          z
            .string()
            .trim()
            .max(
              PREPARATION.maxBulletChars,
              `Keep each point under ${PREPARATION.maxBulletChars} characters.`,
            ),
        )
        .max(8, "Keep each role to 8 points or fewer."),
    )
    .max(30),
  skills: z.array(z.string().trim().min(1).max(60)).max(60, "Keep the skills list to 60 or fewer."),
  coverLetter: z
    .string()
    .trim()
    .min(1, "The cover letter cannot be empty.")
    .max(
      PREPARATION.maxCoverLetterChars,
      `Keep the cover letter under ${PREPARATION.maxCoverLetterChars} characters.`,
    ),
});
export type ReviewEdits = z.infer<typeof reviewEditsSchema>;

/** The user's edits put onto the tailored resume; empty bullets are dropped, roles keep their facts. */
export function applyEdits(current: StructuredProfile, edits: ReviewEdits): StructuredProfile {
  return {
    ...current,
    headline: edits.headline,
    summary: edits.summary,
    experience: current.experience.map((role, i) => ({
      ...role,
      bullets: (edits.experience[i] ?? role.bullets).map(tidy).filter(Boolean),
    })),
    skills: edits.skills
      .map(tidy)
      .filter((s, i, all) => s && all.findIndex((o) => o.toLowerCase() === s.toLowerCase()) === i),
  };
}

export const REGENERATE_SECTIONS = ["summary", "experience", "cover_letter"] as const;
export type RegenerateSection = (typeof REGENERATE_SECTIONS)[number];

export const REGENERATE_LABELS: Record<RegenerateSection, string> = {
  summary: "headline and summary",
  experience: "experience points",
  cover_letter: "cover letter",
};

const SECTION_FLAGS: Record<RegenerateSection, (section: string) => boolean> = {
  summary: (s) => s === "headline" || s === "summary",
  experience: (s) => s.startsWith("experience."),
  cover_letter: (s) => s === "cover_letter",
};

/** Takes one section from a fresh preparation; the rest of the user's (possibly edited) documents stay. */
export function replaceSection(
  section: RegenerateSection,
  current: { tailored: StructuredProfile; coverLetter: string; flags: ReviewFlags },
  fresh: PreparedApplication,
): { tailored: StructuredProfile; coverLetter: string; flags: ReviewFlags } {
  const tailored = { ...current.tailored };
  let coverLetter = current.coverLetter;
  if (section === "summary") {
    tailored.headline = fresh.tailoredResume.headline;
    tailored.summary = fresh.tailoredResume.summary;
  } else if (section === "experience") {
    tailored.experience = current.tailored.experience.map((role, i) => ({
      ...role,
      bullets: fresh.tailoredResume.experience[i]?.bullets ?? role.bullets,
    }));
  } else {
    coverLetter = fresh.coverLetter;
  }
  const inSection = SECTION_FLAGS[section];
  return {
    tailored,
    coverLetter,
    flags: {
      version: 1,
      items: [
        ...current.flags.items.filter((f) => !inSection(f.section)),
        ...fresh.flags.items.filter((f) => inSection(f.section)),
      ],
    },
  };
}

/** Explanations for direct_applications.failure_reason (migration 0018). */
export const FAILURE_MESSAGES: Record<string, string> = {
  resume_not_structured:
    "Your resume has no experience or skills we could use. Check your resume details in Profile, then try again.",
  ai_failed: "The AI could not write your documents this time. Try again.",
  ai_disabled: "AI is not set up yet, so documents cannot be prepared right now.",
  internal: "Something went wrong on our side. Try again.",
  timeout: "Preparing took too long. Try again.",
};

export function failureMessage(reason: string | null): string {
  return (reason && FAILURE_MESSAGES[reason]) || FAILURE_MESSAGES.internal!;
}

/** Which controls the review screen offers in each status (appflow.md 9.1 and 9.3). */
export function reviewControls(status: DirectApplicationStatus, openFlags: number) {
  return {
    canEdit: status === "ready_for_review",
    canApprove: status === "ready_for_review" && openFlags === 0,
    canDownload: status === "approved" || status === "applied",
    canOpenSite: status === "approved" || status === "applied",
    canMarkApplied: status === "approved",
    canCancel: status === "preparing" || status === "ready_for_review" || status === "approved",
    canRetry: status === "failed" || status === "cancelled",
  };
}

/** The resume the application was prepared from (direct_applications.resume_snapshot). */
export function snapshotProfile(raw: unknown): StructuredProfile {
  const snap = (raw && typeof raw === "object" ? raw : {}) as { structured?: unknown };
  return toStructuredProfile(snap.structured);
}

/** "Acme Labs - Product Analyst - " in plain characters, for download file names. */
export function downloadFileBase(company: string, title: string): string {
  const clean = (value: string) =>
    value
      .normalize("NFKD")
      .replace(/[^\w .,&()-]+/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
  const parts = [clean(company), clean(title)].filter(Boolean);
  return parts.length ? `${parts.join(" - ")} - ` : "";
}

export type { AiFlags };
