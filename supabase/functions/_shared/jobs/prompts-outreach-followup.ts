// GENERATED from src/lib/ai/prompts/outreach-followup.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { OUTREACH } from "./constants.ts";
import { UNTRUSTED_DATA_RULES, untrustedBlock, type VersionedPrompt } from "./prompts-shared.ts";

/**
 * A short follow-up to a first email the job seeker already sent (task T39). It may only restate what the
 * first email said: no new claims, numbers, names or links. Doorstep sets the subject ("Re: ...") and adds the
 * opt-out line itself, and the user approves the follow-up before it is sent.
 */
export interface OutreachFollowupInput {
  candidateName: string;
  contactName: string;
  jobTitle: string;
  company: string;
  /** 1 or 2. */
  step: number;
  /** The first email as the user approved and sent it. */
  firstEmail: string;
}

export const outreachFollowupPrompt: VersionedPrompt<OutreachFollowupInput> = {
  id: "outreach.followup",
  version: 1,
  system: [
    "You write a very short, polite follow-up to an email a job seeker already sent and got no answer to.",
    UNTRUSTED_DATA_RULES,
    "Use only what the first email says. Add no new facts, skills, numbers, names, links or claims.",
    "Return only one JSON object, with no commentary and no code fences.",
  ].join("\n"),
  build: ({ candidateName, contactName, jobTitle, company, step, firstEmail }) =>
    [
      'Return JSON with exactly this shape: { "body": "" }',
      "",
      "Rules:",
      `- body: plain text, at most ${OUTREACH.followupMaxWords} words. Start with "Hi ${contactName ? "<first name>" : "there"},"`,
      "  using the recipient's first name if given.",
      step >= 2
        ? "- This is the last follow-up: say so kindly, and ask whether someone else is the right person."
        : "- Briefly refer back to the first email and repeat its one ask.",
      "- No guilt, pressure or urgency. Do not say you are disappointed or that they ignored you.",
      `- Sign off with the job seeker's name: ${JSON.stringify(candidateName || "the candidate")}.`,
      "- No subject, no links, no opt-out line (it is added automatically).",
      "",
      `The recipient: ${JSON.stringify(contactName || "unknown")} at ${JSON.stringify(company)}.`,
      `The role: ${JSON.stringify(jobTitle)}.`,
      untrustedBlock("first_email", firstEmail, 4000),
    ].join("\n"),
};
