import { OUTREACH, PREPARATION } from "@/config/constants";
import { HONESTY_RULES, UNTRUSTED_DATA_RULES, untrustedBlock, type VersionedPrompt } from "./shared";

/**
 * Drafts one outreach email to a person at the company (task T21, appflow.md 10, rules.md section 8).
 * The user reviews and approves every email; Doorstep adds the opt-out line itself, so the model never
 * writes one. The candidate's phone number, email and address are not sent to the model.
 */
export interface OutreachDraftInput {
  candidateName: string;
  /** The candidate's resume without contact details, as JSON. */
  candidateJson: string;
  /** The candidate's LinkedIn profile without contact details, as JSON, or "" when not imported. */
  linkedinJson: string;
  job: { title: string; company: string; description: string };
  contact: { name: string; title: string };
}

export const outreachDraftPrompt: VersionedPrompt<OutreachDraftInput> = {
  id: "outreach.draft",
  version: 1,
  system: [
    "You write a short, honest first email from a job seeker to one person at a company with an open role.",
    UNTRUSTED_DATA_RULES,
    HONESTY_RULES,
    "The email is sent from the job seeker's own address after they read and approve it.",
    "Return only one JSON object, with no commentary and no code fences.",
  ].join("\n"),
  build: ({ candidateName, candidateJson, linkedinJson, job, contact }) =>
    [
      'Return JSON with exactly this shape: { "subject": "", "body": "" }',
      "",
      "Rules:",
      "- subject: under 80 characters, plain and specific, naming the role. No clickbait, no urgency, no",
      '  "Re:" or "Fwd:".',
      `- body: plain text, at most ${OUTREACH.draftMaxWords} words. Start with "Hi ${contact.name ? "<first name>" : "there"},"`,
      "  using the recipient's first name if given. Say which role you are writing about, give two or three",
      "  specific reasons from the candidate's own experience that fit the role, and end with one polite ask",
      "  (for example a short call, or who the right person is). Sign off with the candidate's name:",
      `  ${JSON.stringify(candidateName || "the candidate")}.`,
      "- No flattery or clichés, no claims of knowing the recipient or having spoken before, no fake",
      "  urgency, no attachments mentioned, no links, no opt-out line (it is added automatically).",
      "- Never claim experience, numbers, employers or skills the candidate data does not contain.",
      "",
      `The recipient: ${JSON.stringify(contact.name || "unknown")}, ${JSON.stringify(contact.title || "unknown title")} at ${JSON.stringify(job.company)}.`,
      `The role: ${JSON.stringify(job.title)}.`,
      untrustedBlock("job_description", job.description, PREPARATION.maxJobDescriptionChars),
      "",
      untrustedBlock("candidate", candidateJson, PREPARATION.maxResumeChars),
      ...(linkedinJson
        ? ["", untrustedBlock("linkedin_profile", linkedinJson, PREPARATION.maxResumeChars)]
        : []),
    ].join("\n"),
};
