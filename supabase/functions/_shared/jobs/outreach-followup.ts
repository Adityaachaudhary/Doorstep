// GENERATED from src/lib/outreach/followup.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { OUTREACH } from "./constants.ts";
import type { LLMProvider } from "./ai-provider.ts";
import { outreachFollowupPrompt } from "./prompts-outreach-followup.ts";
import { promptPurpose } from "./prompts-shared.ts";
import { flagUnsupported } from "./applications-validate.ts";

/**
 * Follow-up drafts (task T39). Runtime-neutral: the `schedule-followups` Edge Function runs `runFollowups`
 * with the Supabase store and, when Groq is configured, the model; tests use fakes.
 *
 * A follow-up never sends itself: it is written as a draft and the user approves it like any email.
 * The subject is set by code ("Re: " + the first subject) so Gmail threads it. The body comes from the
 * model only when it stays under the word limit and adds no number or name the first email, the job or the
 * contact does not contain; otherwise, or without a model, a fixed short note is used. So a follow-up never
 * carries a claim the user did not already approve.
 */

export interface DueFollowup {
  rootId: string;
  userId: string;
  step: number;
  subject: string;
  firstEmail: string;
  jobTitle: string;
  company: string;
  contactName: string;
  candidateName: string;
}

export interface FollowupStore {
  claimDue(days: readonly number[], limit: number): Promise<DueFollowup[]>;
  /** Returns the new draft id, or null when the thread no longer wants this follow-up. */
  create(input: {
    rootId: string;
    step: number;
    subject: string;
    body: string;
    days: readonly number[];
  }): Promise<string | null>;
}

export interface FollowupSummary {
  due: number;
  created: number;
  skipped: number;
  failed: number;
  usedAi: number;
  /** Short codes only: no ids, names or text. */
  errors: string[];
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** "Re: <first subject>", once, on one line. */
export function followupSubject(firstSubject: string): string {
  const clean = firstSubject
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /^re:/i.test(clean) ? clean : `Re: ${clean}`;
}

/** The fixed note used without a model or when the model's text cannot be used. */
export function templateFollowup(
  input: Pick<DueFollowup, "step" | "jobTitle" | "company" | "contactName" | "candidateName">,
): string {
  const hello = firstName(input.contactName) ? `Hi ${firstName(input.contactName)},` : "Hi there,";
  // A company lead (T37) has no job title: the note is about working with the company.
  const role = input.jobTitle
    ? input.company
      ? `the ${input.jobTitle} role at ${input.company}`
      : `the ${input.jobTitle} role`
    : input.company
      ? `working with you at ${input.company}`
      : "working with your team";
  const middle =
    input.step >= 2
      ? `I am following up one last time about ${role}. If someone else is the right person to talk to, I would be grateful for a pointer.`
      : `I wanted to follow up on my note about ${role}. I would still be glad to talk if it is a good fit.`;
  const sign = input.candidateName.trim() || "";
  return [hello, "", middle, "", sign ? `Thank you,\n${sign}` : "Thank you"].join("\n");
}

const outputSchema = z.object({ body: z.string().min(1) });

function tidy(body: string): string {
  return body
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The model's body when it is safe to use, else null (the caller then uses the template). */
export function acceptModelBody(body: string, input: DueFollowup): string | null {
  const text = tidy(body);
  if (!text || wordCount(text) > OUTREACH.followupMaxWords) return null;
  if (/https?:\/\/|www\./i.test(text)) return null;
  const sources = [input.firstEmail, input.jobTitle, input.company, input.contactName, input.candidateName];
  if (flagUnsupported("body", text, sources).length > 0) return null;
  return text;
}

export async function writeFollowup(
  llm: LLMProvider | null,
  input: DueFollowup,
): Promise<{ subject: string; body: string; usedAi: boolean }> {
  const subject = followupSubject(input.subject);
  if (llm) {
    try {
      const output = await llm.generateJson({
        system: outreachFollowupPrompt.system,
        prompt: outreachFollowupPrompt.build({
          candidateName: input.candidateName,
          contactName: input.contactName,
          jobTitle: input.jobTitle,
          company: input.company,
          step: input.step,
          firstEmail: input.firstEmail,
        }),
        schema: outputSchema,
        maxTokens: OUTREACH.followupMaxTokens,
        purpose: promptPurpose(outreachFollowupPrompt),
      });
      const body = acceptModelBody(output.body, input);
      if (body) return { subject, body, usedAi: true };
    } catch {
      // Fall back to the fixed note; the user still reads and approves it.
    }
  }
  return { subject, body: templateFollowup(input), usedAi: false };
}

function codeOf(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return `db_${error.code}`;
  }
  return "followup_error";
}

export async function runFollowups(input: {
  llm: LLMProvider | null;
  store: FollowupStore;
  days?: readonly number[];
  limit?: number;
}): Promise<FollowupSummary> {
  const days = input.days ?? OUTREACH.followupDays;
  const due = await input.store.claimDue(days, input.limit ?? OUTREACH.followupsPerCall);
  const summary: FollowupSummary = {
    due: due.length,
    created: 0,
    skipped: 0,
    failed: 0,
    usedAi: 0,
    errors: [],
  };
  for (const item of due) {
    try {
      const draft = await writeFollowup(input.llm, item);
      const id = await input.store.create({ rootId: item.rootId, step: item.step, days, ...draft });
      if (id) {
        summary.created += 1;
        if (draft.usedAi) summary.usedAi += 1;
      } else {
        summary.skipped += 1;
      }
    } catch (error) {
      summary.failed += 1;
      summary.errors.push(codeOf(error));
    }
  }
  return summary;
}
