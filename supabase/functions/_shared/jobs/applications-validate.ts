// GENERATED from src/lib/applications/validate.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { StructuredProfile } from "./profile-schema.ts";

/**
 * Honesty check after tailoring (rules.md section 8, task T18). Deterministic, no AI. It flags, for the
 * user to check on the review screen:
 * - numbers (figures, percentages, years) that do not appear in the source resume;
 * - names (capitalised words such as employers, tools, schools) that appear in neither the resume nor, where
 *   allowed, the job posting;
 * - skills the model added (they are also left out of the tailored resume).
 * The headline and the role bullets describe the candidate, so only the resume counts as a source there.
 * The summary and the cover letter may also name the role, the company and words from the posting.
 */

export type FlagKind = "number" | "name" | "skill";

export interface AiFlag {
  /** "headline", "summary", "experience.<index>", "skills" or "cover_letter". */
  section: string;
  kind: FlagKind;
  value: string;
}

export interface AiFlags {
  version: 1;
  items: AiFlag[];
}

const WORD_SPLIT = /[^\p{L}\p{N}+#]+/u;

/** Lowercase words of a text, accents removed, split on anything that is not a letter, digit, + or #. */
export function wordsOf(text: string): Set<string> {
  return new Set(
    text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().split(WORD_SPLIT).filter(Boolean),
  );
}

const NUMBER = /\d+(?:[.,]\d+)*/g;
const normaliseNumber = (value: string) => value.replace(/,/g, "").replace(/\.0+$/, "");

export function numbersOf(text: string): Set<string> {
  return new Set([...text.matchAll(NUMBER)].map((m) => normaliseNumber(m[0])));
}

/** Words that may be capitalised in a letter or resume without being a claim. */
const ALWAYS_OK = new Set(
  (
    "i i'm i've i'd i'll dear hiring team manager managers sincerely regards best kind thank thanks yours " +
    "warm warmly respectfully cheers mr mrs ms dr " +
    "january february march april may june july august september october november december " +
    "jan feb mar apr jun jul aug sep sept oct nov dec " +
    "monday tuesday wednesday thursday friday saturday sunday present"
  ).split(" "),
);

/** Capitalised words that do not start a sentence or a line. */
function capitalisedWords(text: string): string[] {
  const out: string[] = [];
  const pattern = /[A-Z][\p{L}\p{N}+#&.'’-]*/gu;
  for (const match of text.matchAll(pattern)) {
    // Spaces, quotes and brackets before the word do not count; a line break does (a new line starts here).
    const before = text.slice(0, match.index).replace(/[ \t"'“‘(\[]+$/u, "");
    const startsSentence = before === "" || /[.!?:;\n•\-–—*]$/u.test(before);
    if (startsSentence) continue;
    const word = match[0].replace(/['’]s$/u, "").replace(/[.'’-]+$/u, "");
    if (word) out.push(word);
  }
  return out;
}

export interface SourceFacts {
  /** The resume: extracted text plus the structured profile. */
  resume: { text: string; profile: StructuredProfile };
  job: { title: string; company: string; description: string };
}

interface Corpus {
  words: Set<string>;
  numbers: Set<string>;
}

function corpus(...texts: string[]): Corpus {
  const all = texts.join("\n");
  return { words: wordsOf(all), numbers: numbersOf(all) };
}

function checkText(section: string, text: string, allowed: Corpus[]): AiFlag[] {
  const flags: AiFlag[] = [];
  const hasWord = (w: string) => allowed.some((c) => c.words.has(w));
  const hasNumber = (n: string) => allowed.some((c) => c.numbers.has(n));

  for (const match of text.matchAll(NUMBER)) {
    const value = normaliseNumber(match[0]);
    if (!hasNumber(value)) flags.push({ section, kind: "number", value: match[0] });
  }
  for (const word of capitalisedWords(text)) {
    const parts = [...wordsOf(word)];
    if (parts.length === 0 || ALWAYS_OK.has(word.toLowerCase())) continue;
    if (parts.every((p) => hasWord(p) || ALWAYS_OK.has(p) || /^\d/.test(p))) continue;
    flags.push({ section, kind: "name", value: word });
  }
  return flags;
}

/** All flags for one tailored application, without duplicates. */
export function validateTailoring(
  input: { tailored: StructuredProfile; coverLetter: string; removedSkills: string[] },
  source: SourceFacts,
): AiFlags {
  const resume = corpus(source.resume.text, JSON.stringify(source.resume.profile));
  const job = corpus(source.job.title, source.job.company, source.job.description);

  const items: AiFlag[] = [
    ...checkText("headline", input.tailored.headline, [resume]),
    ...checkText("summary", input.tailored.summary, [resume, job]),
    ...input.tailored.experience.flatMap((e, i) =>
      checkText(`experience.${i}`, e.bullets.join("\n"), [resume]),
    ),
    ...checkText("cover_letter", input.coverLetter, [resume, job]),
    ...input.removedSkills.map((value) => ({ section: "skills", kind: "skill" as const, value })),
  ];

  const seen = new Set<string>();
  return {
    version: 1,
    items: items.filter((f) => {
      const id = `${f.section}|${f.kind}|${f.value.toLowerCase()}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    }),
  };
}

/**
 * Numbers and names in `text` that appear in none of `sources` (used for outreach drafts, task T21).
 * Same rules as the application check: sentence-initial words and common letter words are not names.
 */
export function flagUnsupported(section: string, text: string, sources: string[]): AiFlag[] {
  const seen = new Set<string>();
  return checkText(section, text, [corpus(...sources)]).filter((f) => {
    const id = `${f.kind}|${f.value.toLowerCase()}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
