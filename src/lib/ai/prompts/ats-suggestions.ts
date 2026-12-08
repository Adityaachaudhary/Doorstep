import { ATS, RESUME_PARSING } from "@/config/constants";
import { HONESTY_RULES, UNTRUSTED_DATA_RULES, untrustedBlock, type VersionedPrompt } from "./shared";

export interface AtsSuggestionsInput {
  /** Resume text with the email address and phone number removed. */
  resumeText: string;
  /** Checks that did not pass, as "label: detail". Written by Doorstep, not by the user. */
  issues: string[];
  job: { title: string; description: string } | null;
}

/**
 * Optional advice on top of the deterministic ATS report (task T11). The score never depends on it.
 */
export const atsSuggestionsPrompt: VersionedPrompt<AtsSuggestionsInput> = {
  id: "ats.suggestions",
  version: 1,
  system: [
    "You review resumes for how well applicant tracking systems and recruiters can read them.",
    UNTRUSTED_DATA_RULES,
    HONESTY_RULES,
    "Suggest only changes to wording, order, layout and emphasis of facts already in the resume. Never",
    "suggest adding a skill, employer, title, qualification, number or result the resume does not show.",
    "When a job keyword is missing, say to add it only if it is true for the candidate.",
    "Return only one JSON object, with no commentary and no code fences.",
  ].join("\n"),
  build: ({ resumeText, issues, job }) =>
    [
      `Give at most ${ATS.maxSuggestions} specific, practical suggestions to improve this resume, most`,
      'useful first. Each is one or two plain sentences addressed to the candidate as "you", under',
      `${ATS.maxSuggestionChars} characters. Do not repeat the same advice twice.`,
      "",
      'Return: { "suggestions": ["..."] }',
      "",
      "Problems Doorstep's automatic checks found:",
      ...(issues.length ? issues.map((i) => `- ${i}`) : ["- none"]),
      "",
      untrustedBlock("resume", resumeText, RESUME_PARSING.maxTextChars),
      ...(job
        ? ["", untrustedBlock("job_posting", `${job.title}\n\n${job.description}`, ATS.jobTextMaxChars)]
        : []),
    ].join("\n"),
};
