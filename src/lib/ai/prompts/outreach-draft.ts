import { OUTREACH, PREPARATION } from "@/config/constants";
import { HONESTY_RULES, UNTRUSTED_DATA_RULES, untrustedBlock, type VersionedPrompt } from "./shared";

/**
 * Drafts one outreach email to a person at the company (task T21, appflow.md 10, rules.md section 8). For
 * a company lead (T37) there is no posted job: the email opens with the lead's dated signal and asks about
 * the kind of role the candidate wants.
 * The user's own writing rules (T41) are followed, and the facts in them are true. When the resume goes
 * out attached, the email may say so once.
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
  /** Set for a company lead: no posted job. */
  lead?: { signal: string; targetRoles: string[] };
  /** The user's saved writing rules (T41), at most one per kind. */
  rules?: WritingRule[];
  /** The resume goes out attached as a PDF (T41). */
  resumeAttached?: boolean;
}

export type WritingRuleKind = "sign_off" | "fact" | "avoid" | "subject_style" | "other";

export interface WritingRule {
  kind: WritingRuleKind;
  text: string;
}

export const WRITING_RULE_LABELS: Record<WritingRuleKind, string> = {
  sign_off: "Sign-off",
  fact: "A fact about me",
  avoid: "Never write",
  subject_style: "Subject line style",
  other: "Other",
};

function rulesBlock(rules: WritingRule[] | undefined): string[] {
  const list = (rules ?? []).filter((r) => r.text.trim()).slice(0, 5);
  if (!list.length) return [];
  return [
    "",
    "The candidate's own writing rules. Follow every one; a fact in them is true and you may use it. If a rule",
    "conflicts with the rules above about honesty, links or opt-out lines, the rules above win.",
    ...list.map((r) => `- ${WRITING_RULE_LABELS[r.kind]}: ${JSON.stringify(r.text.slice(0, 300))}`),
  ];
}

export const outreachDraftPrompt: VersionedPrompt<OutreachDraftInput> = {
  id: "outreach.draft",
  version: 3,
  system: [
    "You write a short, honest first email from a job seeker to one person at a company, about an open role",
    "or, when the company has posted no job, about the kind of role the job seeker wants.",
    UNTRUSTED_DATA_RULES,
    HONESTY_RULES,
    "The email is sent from the job seeker's own address after they read and approve it.",
    "Return only one JSON object, with no commentary and no code fences.",
  ].join("\n"),
  build: ({ candidateName, candidateJson, linkedinJson, job, contact, lead, rules, resumeAttached }) =>
    [
      'Return JSON with exactly this shape: { "subject": "", "body": "" }',
      "",
      "Rules:",
      lead
        ? "- subject: under 80 characters, plain and specific, naming the kind of role. No clickbait, no urgency, no"
        : "- subject: under 80 characters, plain and specific, naming the role. No clickbait, no urgency, no",
      '  "Re:" or "Fwd:".',
      `- body: plain text, at most ${OUTREACH.draftMaxWords} words. Start with "Hi ${contact.name ? "<first name>" : "there"},"`,
      ...(lead
        ? [
            "  using the recipient's first name if given. The company has posted no job. Right after the",
            "  greeting, open with one sentence about the company news below, in your own words and with its date",
            "  as given; add nothing to it. Then say which kind of role the candidate is looking for (from the",
            "  target roles), give two or three specific reasons from the candidate's own experience that fit",
            "  what the company does, and end with one polite ask (a short call, or who the right person is).",
            "  Do not say or suggest the company has an open role.",
          ]
        : [
            "  using the recipient's first name if given. Say which role you are writing about, give two or three",
            "  specific reasons from the candidate's own experience that fit the role, and end with one polite ask",
            "  (for example a short call, or who the right person is).",
          ]),
      `  Sign off with the candidate's name: ${JSON.stringify(candidateName || "the candidate")}, unless a sign-off`,
      "  rule below says otherwise.",
      resumeAttached
        ? "- The candidate's resume is attached as a PDF. You may say so once, briefly."
        : "- Nothing is attached to this email, so do not mention an attachment or a resume being attached.",
      "- No flattery or clichés, no claims of knowing the recipient or having spoken before, no fake",
      "  urgency, no links, no opt-out line (it is added automatically).",
      "- Never claim experience, numbers, employers or skills the candidate data does not contain.",
      ...rulesBlock(rules),
      "",
      `The recipient: ${JSON.stringify(contact.name || "unknown")}, ${JSON.stringify(contact.title || "unknown title")} at ${JSON.stringify(job.company)}.`,
      ...(lead
        ? [
            `The candidate's target roles: ${JSON.stringify(lead.targetRoles.slice(0, 5))}.`,
            untrustedBlock("company_news", lead.signal, 300),
            "",
            untrustedBlock("company_description", job.description, PREPARATION.maxJobDescriptionChars),
          ]
        : [
            `The role: ${JSON.stringify(job.title)}.`,
            untrustedBlock("job_description", job.description, PREPARATION.maxJobDescriptionChars),
          ]),
      "",
      untrustedBlock("candidate", candidateJson, PREPARATION.maxResumeChars),
      ...(linkedinJson
        ? ["", untrustedBlock("linkedin_profile", linkedinJson, PREPARATION.maxResumeChars)]
        : []),
    ].join("\n"),
};
