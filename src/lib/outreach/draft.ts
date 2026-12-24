import { z } from "zod";
import { OUTREACH, PREPARATION } from "@/config/constants";
import type { LLMProvider } from "@/lib/ai/provider";
import { outreachDraftPrompt, type WritingRule } from "@/lib/ai/prompts/outreach-draft";
import { promptPurpose } from "@/lib/ai/prompts/shared";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import { candidateForPrompt } from "@/lib/applications/tailor";
import { flagUnsupported, type AiFlag } from "@/lib/applications/validate";
import { dropNulls, isEmptyProfile } from "@/lib/documents/resume-structure";
import { AppError } from "@/lib/errors";
import { OPT_OUT_LINE } from "@/lib/gmail/mime";

/**
 * Outreach drafts (task T21, appflow.md 10). Pure apart from the model call passed in: what the model sees,
 * what it may return, the honesty check, the editor's limits and which controls each status offers.
 */

export type OutreachStatus = "draft" | "approved" | "sending" | "sent" | "failed" | "cancelled";

export const OUTREACH_STATUS_FILTERS = [
  "draft",
  "approved",
  "sending",
  "sent",
  "failed",
  "cancelled",
] as const satisfies readonly OutreachStatus[];

export function parseOutreachStatus(value: unknown): OutreachStatus | null {
  return typeof value === "string" && (OUTREACH_STATUS_FILTERS as readonly string[]).includes(value)
    ? (value as OutreachStatus)
    : null;
}

/** The list filter: a status, or "replied" for first emails the user marked as replied (T39). */
export function parseOutreachFilter(value: unknown): OutreachStatus | "replied" | null {
  return value === "replied" ? "replied" : parseOutreachStatus(value);
}

export const MAX_SUBJECT_CHARS = 150;
export const MAX_BODY_CHARS = 5000;

const oneLine = (value: string) =>
  value
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const clip = (value: string, max: number) => (value.length <= max ? value : value.slice(0, max).trimEnd());

/** The model's answer; nulls dropped. */
export const draftOutputSchema = z.preprocess(
  dropNulls,
  z.object({ subject: z.string().min(1), body: z.string().min(1) }),
);

/** Tidies the model's text: a one-line subject, no stray opt-out text, normal line breaks. */
export function cleanDraft(output: { subject: string; body: string }): { subject: string; body: string } {
  const subject = clip(oneLine(output.subject).replace(/^(re|fwd?):\s*/i, ""), MAX_SUBJECT_CHARS);
  const body = clip(
    output.body
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    MAX_BODY_CHARS,
  );
  if (!subject || !body) throw new AppError("AI_FAILED", "empty draft");
  return { subject, body };
}

export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Profile JSON for the prompt without contact details, or "" when there is nothing useful. */
export function profileForPrompt(profile: StructuredProfile | null): string {
  return profile && !isEmptyProfile(profile) ? candidateForPrompt(profile) : "";
}

export interface DraftSource {
  candidateName: string;
  resume: { text: string; profile: StructuredProfile };
  linkedin: { text: string; profile: StructuredProfile } | null;
  job: { title: string; company: string; description: string };
  contact: { name: string; title: string };
  /** A company lead (T37): the signal line ("Raised a Series A (12 Dec 2026)") and the user's target roles. */
  lead?: { signal: string; targetRoles: string[] };
  /** The user's writing rules (T41): followed by the prompt, and true facts for the honesty check. */
  rules?: WritingRule[];
  /** The resume goes out attached (T41). */
  resumeAttached?: boolean;
}

export interface GeneratedDraft {
  subject: string;
  body: string;
  flags: { version: 1; items: AiFlag[] };
}

/** One model call, then the honesty check: numbers and names not in the user's data, the job or the contact. */
export async function generateDraft(llm: LLMProvider, source: DraftSource): Promise<GeneratedDraft> {
  if (isEmptyProfile(source.resume.profile)) {
    throw new AppError("VALIDATION", "Check and save your structured resume in Profile first.");
  }
  const output = await llm.generateJson({
    system: outreachDraftPrompt.system,
    prompt: outreachDraftPrompt.build({
      candidateName: source.candidateName,
      candidateJson: profileForPrompt(source.resume.profile),
      linkedinJson: profileForPrompt(source.linkedin?.profile ?? null),
      job: source.job,
      contact: source.contact,
      lead: source.lead,
      rules: source.rules,
      resumeAttached: source.resumeAttached,
    }),
    schema: draftOutputSchema,
    maxTokens: OUTREACH.draftMaxTokens,
    purpose: promptPurpose(outreachDraftPrompt),
  });
  const draft = cleanDraft(output);

  const sources = [
    source.resume.text,
    JSON.stringify(source.resume.profile),
    source.linkedin?.text ?? "",
    source.linkedin ? JSON.stringify(source.linkedin.profile) : "",
    source.job.title,
    source.job.company,
    source.job.description.slice(0, PREPARATION.maxJobDescriptionChars),
    source.contact.name,
    source.contact.title,
    source.candidateName,
    source.lead?.signal ?? "",
    ...(source.lead?.targetRoles ?? []),
    ...(source.rules ?? []).map((r) => r.text),
  ];
  const items = [
    ...flagUnsupported("subject", draft.subject, sources),
    ...flagUnsupported("body", draft.body, sources),
  ];
  return { ...draft, flags: { version: 1, items } };
}

/** What the user may change in the editor. The subject is one line, so no header can be injected. */
export const draftEditsSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(1, "Add a subject.")
    .max(MAX_SUBJECT_CHARS, `Keep the subject under ${MAX_SUBJECT_CHARS} characters.`)
    .refine((s) => !/[\r\n]/.test(s), "The subject must be one line."),
  body: z
    .string()
    .trim()
    .min(1, "The email cannot be empty.")
    .max(MAX_BODY_CHARS, `Keep the email under ${MAX_BODY_CHARS} characters.`),
});
export type DraftEdits = z.infer<typeof draftEditsSchema>;

/** Which controls the editor offers in each status (appflow.md 10.1 and 10.3). */
export function outreachControls(status: OutreachStatus, gmailConnected: boolean) {
  return {
    canEdit: status === "draft",
    canApprove: status === "draft" && gmailConnected,
    needsGmail: status === "draft" && !gmailConnected,
    canUnapprove: status === "approved",
    canSkip: status === "draft",
    canCancel: status === "approved",
  };
}

/** The opt-out line every email ends with (the link is made per email when it is sent, task T22). */
/** The footer as the editor shows it; the real link is added when the email is sent (T22). */
export const OPT_OUT_PREVIEW = `${OPT_OUT_LINE} [opt-out link]`;

/** Messages for the reasons the outreach functions raise (migrations 0008 and 0020). */
export const OUTREACH_ERRORS: Record<string, [AppError["code"], string]> = {
  job_not_found: ["NOT_FOUND", "This job is no longer listed."],
  job_not_outreach: ["CONFLICT", "This job is set up for Apply directly. Prepare an application instead."],
  job_not_in_feed: ["NOT_FOUND", "This job is not in your feed."],
  contact_not_found: ["CONFLICT", "The contact for this company changed. Reload the job and try again."],
  email_blocked: ["EMAIL_BLOCKED", "This address cannot be emailed: it is not verified or it opted out."],
  draft_exists: ["CONFLICT", "You already have an email for this job."],
  gmail_not_connected: ["GMAIL_NOT_CONNECTED", "Connect Gmail in Settings before approving emails."],
  daily_cap_zero: ["PLAN_LIMIT", "Your daily sending limit is zero. Check your plan in Billing."],
  no_slot: ["CONFLICT", "No sending slot is free in the next weeks. Try again later."],
  invalid_transition: ["CONFLICT", "This email changed in the meantime. Reload the page."],
  not_found: ["NOT_FOUND", "This email was not found."],
  lead_not_found: ["NOT_FOUND", "This company is no longer listed."],
  lead_not_in_feed: ["NOT_FOUND", "This company is not in your list."],
  thread_closed: [
    "CONFLICT",
    "This thread is closed: you marked a reply or a bounce, so no follow-up is sent.",
  ],
};
