// GENERATED from src/lib/ai/prompts/application-tailor.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { PREPARATION } from "./constants.ts";
import { HONESTY_RULES, UNTRUSTED_DATA_RULES, untrustedBlock, type VersionedPrompt } from "./prompts-shared.ts";

/**
 * Tailors the resume to one job and writes the cover letter (task T18, Architecture 5.6), in one call.
 * The model only rewrites wording: employers, titles, dates, education and contact details are copied from
 * the source resume by code, so it never returns them. The phone number, email and address are not sent.
 */
export interface TailorPromptInput {
  /** The candidate's name, for the cover letter's sign-off only. */
  candidateName: string;
  /** The candidate's resume without contact details, as JSON; roles carry an `id`. */
  candidateJson: string;
  job: { title: string; company: string; description: string };
}

export const applicationTailorPrompt: VersionedPrompt<TailorPromptInput> = {
  id: "application.tailor",
  version: 1,
  system: [
    "You tailor a job seeker's resume to one job posting and write their cover letter.",
    UNTRUSTED_DATA_RULES,
    HONESTY_RULES,
    "Tailoring means choosing what to emphasise and rewording it for this job. It never means adding",
    "experience, tools, numbers, results, employers or dates the candidate's data does not contain. If the",
    "job asks for something the candidate does not have, do not claim it.",
    "Return only one JSON object, with no commentary and no code fences.",
  ].join("\n"),
  build: ({ candidateName, candidateJson, job }) =>
    [
      "Return JSON with exactly this shape:",
      "",
      "{",
      '  "headline": "",',
      '  "summary": "",',
      '  "experience": [{ "id": 0, "bullets": [""] }],',
      '  "skills": [""],',
      '  "cover_letter": ""',
      "}",
      "",
      "Rules:",
      "- headline: one line describing the candidate, built only from their own titles and skills. Do not",
      "  copy the job title unless the candidate has held that title.",
      "- summary: 2 to 4 sentences for this job, using only the candidate's facts.",
      "- experience: one entry per role in the candidate data, with the same id. Rewrite that role's bullets",
      "  to bring out what matters for this job; keep every number exactly as written; do not merge roles or",
      "  move achievements between roles. At most 6 bullets per role.",
      "- skills: the candidate's skills, most relevant to this job first. Only skills from the candidate data.",
      `- cover_letter: plain text, 200 to 350 words, starting "Dear Hiring Team," and ending with`,
      `  "Sincerely," and the name ${JSON.stringify(candidateName || "the candidate")} on the next line.`,
      "  Name the role and the company. Be specific and plain: no flattery, no clichés, no claims of knowing",
      "  anyone at the company, no invented reasons or achievements.",
      "",
      `The job: ${JSON.stringify(job.title)} at ${JSON.stringify(job.company)}.`,
      untrustedBlock("job_description", job.description, PREPARATION.maxJobDescriptionChars),
      "",
      untrustedBlock("candidate", candidateJson, PREPARATION.maxResumeChars),
    ].join("\n"),
};
