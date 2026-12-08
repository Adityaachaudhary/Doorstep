import { RESUME_PARSING } from "@/config/constants";
import { HONESTY_RULES, UNTRUSTED_DATA_RULES, untrustedBlock, type VersionedPrompt } from "./shared";

/**
 * Turns extracted resume text into the structured profile (task T09, Architecture 5.2).
 * The email address and phone number are removed before the text is sent (rules.md section 8) and are
 * filled in from the text by code instead.
 */
export const resumeStructurePrompt: VersionedPrompt<{ text: string }> = {
  id: "resume.structure",
  version: 1,
  system: [
    "You convert a resume into JSON for a job search app.",
    UNTRUSTED_DATA_RULES,
    HONESTY_RULES,
    "Copy facts as written in the resume: do not reword bullets, translate, summarise or improve them.",
    "Return only one JSON object, with no commentary and no code fences.",
  ].join("\n"),
  build: ({ text }) =>
    [
      "Read the resume below and return JSON with exactly this shape. Use an empty string or an empty",
      'list when the resume does not say. Keep dates as written (for example "Jan 2022" or "2022");',
      'use "Present" for a current role.',
      "",
      "{",
      '  "contact": { "name": "", "location": "", "links": [""] },',
      '  "headline": "",',
      '  "summary": "",',
      '  "experience": [{ "company": "", "title": "", "location": "", "start": "", "end": "", "bullets": [""] }],',
      '  "education": [{ "institution": "", "degree": "", "field": "", "start": "", "end": "" }],',
      '  "skills": [""],',
      '  "projects": [{ "name": "", "description": "", "link": "" }],',
      '  "certifications": [""]',
      "}",
      "",
      "Rules:",
      "- headline: the candidate's own one-line title if the resume has one, otherwise the most recent job title.",
      "- summary: the resume's own summary or objective paragraph, copied; empty if there is none.",
      "- experience: newest first, one entry per role; bullets are the achievement lines of that role.",
      "- skills: individual skills, tools and languages, one per item, without category labels.",
      "- links: web addresses such as LinkedIn, GitHub or a portfolio. The email address and phone number",
      "  were replaced with [email] and [phone]; leave them out.",
      "",
      untrustedBlock("resume", text, RESUME_PARSING.maxTextChars),
    ].join("\n"),
};
