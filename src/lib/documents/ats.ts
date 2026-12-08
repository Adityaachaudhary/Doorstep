import { z } from "zod";
import { ATS } from "@/config/constants";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";

/**
 * ATS resume check (task T11, PRD 7.2 ATS-01 and ATS-03). Pure and deterministic: the same resume, target
 * roles and job always give the same score. Points per area: contact 15, sections 25, length 15,
 * formatting 20, keywords 25. A check that cannot apply is "skipped" and left out of the total, so the
 * score is the share of points earned out of the points that applied.
 */

export type AtsCategory = "contact" | "sections" | "length" | "formatting" | "keywords";
export type AtsStatus = "pass" | "warn" | "fail" | "skipped";
export type AtsSeverity = "high" | "medium" | "low";

export interface AtsCheck {
  id: string;
  category: AtsCategory;
  label: string;
  status: AtsStatus;
  points: number;
  maxPoints: number;
  severity: AtsSeverity;
  /** What was found, in plain language. Never quotes resume text. */
  detail: string;
  /** What to do about it. Null when the check passed or was skipped. */
  fix: string | null;
}

export interface AtsKeywords {
  source: "job" | "target_roles";
  found: string[];
  missing: string[];
}

export interface AtsScore {
  score: number;
  checks: AtsCheck[];
  keywords: AtsKeywords | null;
  words: number;
}

export interface AtsInput {
  /** Text extracted from the resume file (or pasted). */
  text: string;
  /** The reviewed resume details. */
  profile: StructuredProfile;
  /** From preferences; used for keywords when no job is chosen. */
  targetRoles: string[];
  job?: { title: string; description: string } | null;
}

export const CATEGORY_LABELS: Record<AtsCategory, string> = {
  contact: "Contact details",
  sections: "Sections",
  length: "Length",
  formatting: "Formatting",
  keywords: "Keywords",
};

// ---------------------------------------------------------------------------------------------------
// Text helpers

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/;

export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.+#-]*/gu)?.length ?? 0;
}

/** Characters that usually come from icon fonts or broken encodings: private use area and U+FFFD. */
export function countOddCharacters(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if ((code >= 0xe000 && code <= 0xf8ff) || code === 0xfffd) count++;
  }
  return count;
}

/**
 * Share of lines with one or two words. Columns, tables and text boxes come out of a PDF as many short
 * fragments, so a high share suggests a layout that applicant tracking systems read out of order.
 * Null when the text has too few lines to judge.
 */
export function fragmentRatio(text: string): number | null {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 15) return null;
  const short = lines.filter((l) => countWords(l) <= 2).length;
  return short / lines.length;
}

/** Lower case, accents kept, every run of other characters turned into one space, padded with spaces. */
function searchable(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim()} `;
}

/** True when `term` appears in the prepared text as whole words (simple plural forms accepted). */
function mentions(haystack: string, term: string): boolean {
  const t = searchable(term).trim();
  if (!t) return false;
  const forms = new Set([t, `${t}s`, t.endsWith("s") ? t.slice(0, -1) : t]);
  return [...forms].some((f) => f && haystack.includes(` ${f} `));
}

// ---------------------------------------------------------------------------------------------------
// Job keywords

const STOPWORDS = new Set(
  (
    "a about above across after again all also am an and any are as at be because been before being " +
    "below between both but by can could did do does doing during each either etc few for from further " +
    "get gets had has have having he her here hers how i if in into is it its itself just less like may " +
    "me might more most must my no nor not now of off on once one only or other our ours out over own " +
    "per plus same she should so some such than that the their theirs them then there these they this " +
    "those through to too under until up upon us very via was we well were what when where which while " +
    "who whom why will with within without would yet you your yours " +
    // Job posting words that say nothing about the skills needed.
    "ability able apply applicant applicants applications benefit benefits candidate candidates career " +
    "company day days degree desired employee employees employer environment equal excellent " +
    "experience experienced field good great help highly hire hiring ideal including job jobs join " +
    "key knowledge looking member members new offer opportunity opportunities part people plus " +
    "position preferred proven related required requirement requirements responsibilities " +
    "responsibility responsible role roles salary skill skills strong team teams time understanding " +
    "using work working world year years years' what's we're you'll you're"
  ).split(" "),
);

function isKeywordToken(token: string): boolean {
  if (token.length < 2 && !/^[a-z]$/i.test(token)) return false;
  if (!/\p{L}/u.test(token)) return false;
  return !STOPWORDS.has(token.toLowerCase());
}

/** A token that looks like a tool or acronym in the original text: "SQL", "Node.js", "C++", "dbt". */
function looksTechnical(original: string): boolean {
  return /[A-Z].*[A-Z]|[+#]|\.\w|\d/.test(original.slice(1)) || /^[A-Z]{2,}$/.test(original);
}

/**
 * Keywords from a job posting, most important first. Deterministic: two-word phrases and words that the
 * posting repeats, look like tools or acronyms, or appear in the job title.
 */
export function extractJobKeywords(
  title: string,
  description: string,
  max: number = ATS.maxJobKeywords,
): string[] {
  const text = `${title}\n${description.slice(0, ATS.jobTextMaxChars)}`;
  const titleWords = new Set(
    (title.match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*/gu) ?? []).map((w) => w.toLowerCase()),
  );

  // Sentences and list items are separate runs, so phrases never cross them.
  const runs = text.split(/\n+|[.,;:!?()[\]{}|/•·]+(?:\s|$)|\s[-–—]\s/u);
  const single = new Map<string, { count: number; display: string; boost: number }>();
  const pairs = new Map<string, { count: number; display: string }>();

  for (const run of runs) {
    const tokens = (run.match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*/gu) ?? []).map((t) => t.replace(/[.-]+$/, ""));
    let previous: string | null = null;
    for (const [index, original] of tokens.entries()) {
      if (!isKeywordToken(original)) {
        previous = null;
        continue;
      }
      const key = original.toLowerCase();
      const entry = single.get(key) ?? { count: 0, display: original, boost: 0 };
      entry.count++;
      if (looksTechnical(original)) entry.boost = Math.max(entry.boost, 2);
      if (titleWords.has(key)) entry.boost = Math.max(entry.boost, 2);
      // A capitalised word inside a sentence is usually a product or tool name ("experience with Looker").
      if (index > 0 && /^\p{Lu}/u.test(original)) entry.boost = Math.max(entry.boost, 1);
      single.set(key, entry);
      if (previous) {
        const pairKey = `${previous.toLowerCase()} ${key}`;
        const pair = pairs.get(pairKey) ?? { count: 0, display: `${previous} ${original}` };
        pair.count++;
        pairs.set(pairKey, pair);
      }
      previous = original;
    }
  }

  const candidates: Array<{ key: string; display: string; weight: number }> = [];
  for (const [key, pair] of pairs) {
    const inTitle = key.split(" ").every((w) => titleWords.has(w));
    if (pair.count >= 2 || inTitle)
      candidates.push({ key, display: pair.display, weight: pair.count * 2 + (inTitle ? 3 : 0) });
  }
  const phraseKeys = candidates.map((c) => c.key);
  for (const [key, entry] of single) {
    // A word that only ever appears inside a chosen phrase ("BI" in "Power BI") adds nothing on its own.
    const inPhrase = phraseKeys.some(
      (k) => k.split(" ").includes(key) && (pairs.get(k)?.count ?? 0) >= entry.count,
    );
    if (inPhrase) continue;
    if (entry.count >= 2 || entry.boost > 0) {
      candidates.push({ key, display: entry.display, weight: entry.count + entry.boost });
    }
  }
  candidates.sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key));

  const chosen: Array<{ key: string; display: string }> = [];
  for (const candidate of candidates) {
    if (chosen.length >= max) break;
    // A word already covered by a chosen phrase adds nothing.
    if (!candidate.key.includes(" ") && chosen.some((c) => c.key.split(" ").includes(candidate.key)))
      continue;
    chosen.push(candidate);
  }
  return chosen.map((c) => c.display);
}

// ---------------------------------------------------------------------------------------------------
// Checks

type Draft = Omit<AtsCheck, "fix"> & { fix?: string | null };

function check(draft: Draft): AtsCheck {
  return {
    ...draft,
    fix: draft.status === "pass" || draft.status === "skipped" ? null : (draft.fix ?? null),
  };
}

function contactChecks(text: string, profile: StructuredProfile): AtsCheck[] {
  const c = profile.contact;
  const email = Boolean(c.email) || EMAIL.test(text);
  const phone = Boolean(c.phone) || PHONE.test(text);
  return [
    check({
      id: "contact_name",
      category: "contact",
      label: "Name",
      status: c.name ? "pass" : "fail",
      points: c.name ? 3 : 0,
      maxPoints: 3,
      severity: "high",
      detail: c.name ? "Your name is at the top." : "We could not find your name.",
      fix: "Put your full name as plain text on the first line, not inside an image or a header area.",
    }),
    check({
      id: "contact_email",
      category: "contact",
      label: "Email address",
      status: email ? "pass" : "fail",
      points: email ? 5 : 0,
      maxPoints: 5,
      severity: "high",
      detail: email ? "An email address is included." : "We could not find an email address.",
      fix: "Add your email address as plain text near your name so recruiters can reach you.",
    }),
    check({
      id: "contact_phone",
      category: "contact",
      label: "Phone number",
      status: phone ? "pass" : "warn",
      points: phone ? 4 : 0,
      maxPoints: 4,
      severity: "medium",
      detail: phone ? "A phone number is included." : "We could not find a phone number.",
      fix: "Add a phone number with the country code, as plain text near your name.",
    }),
    check({
      id: "contact_location",
      category: "contact",
      label: "Location",
      status: c.location ? "pass" : "warn",
      points: c.location ? 3 : 0,
      maxPoints: 3,
      severity: "low",
      detail: c.location ? "Your location is included." : "We could not find your city or region.",
      fix: "Add your city and country. Many systems filter candidates by location.",
    }),
  ];
}

function sectionChecks(profile: StructuredProfile): AtsCheck[] {
  const roles = profile.experience.filter((e) => e.title || e.company).length;
  const hasEducation = profile.education.some((e) => e.institution || e.degree);
  const skills = profile.skills.length;
  const hasSummary = Boolean(profile.summary);
  return [
    check({
      id: "section_experience",
      category: "sections",
      label: "Work experience",
      status: roles ? "pass" : "fail",
      points: roles ? 10 : 0,
      maxPoints: 10,
      severity: "high",
      detail: roles
        ? `${roles} ${roles === 1 ? "role" : "roles"} found.`
        : "We could not find a work experience section.",
      fix: 'Add a section titled "Experience" listing each role with job title, employer and dates. Internships and volunteer work count.',
    }),
    check({
      id: "section_education",
      category: "sections",
      label: "Education",
      status: hasEducation ? "pass" : "warn",
      points: hasEducation ? 5 : 0,
      maxPoints: 5,
      severity: "medium",
      detail: hasEducation ? "An education section is included." : "We could not find an education section.",
      fix: 'Add a section titled "Education" with the school, qualification and dates.',
    }),
    check({
      id: "section_skills",
      category: "sections",
      label: "Skills",
      status: skills ? "pass" : "fail",
      points: skills ? 6 : 0,
      maxPoints: 6,
      severity: "high",
      detail: skills
        ? `${skills} ${skills === 1 ? "skill" : "skills"} listed.`
        : "We could not find a skills section.",
      fix: 'Add a section titled "Skills" listing the tools, languages and methods you use, separated by commas.',
    }),
    check({
      id: "section_summary",
      category: "sections",
      label: "Summary",
      status: hasSummary ? "pass" : "warn",
      points: hasSummary ? 4 : 0,
      maxPoints: 4,
      severity: "low",
      detail: hasSummary ? "A summary is included." : "There is no summary at the top.",
      fix: "Add two or three sentences at the top saying what you do and the kind of role you want, using your own experience.",
    }),
  ];
}

function lengthCheck(words: number): AtsCheck {
  const base = { id: "length_words", category: "length" as const, label: "Length", maxPoints: 15 };
  if (words < 150) {
    return check({
      ...base,
      status: "fail",
      points: 0,
      severity: "high",
      detail: `About ${words} words, which is very short.`,
      fix: "Describe each role in two to five lines: what you did and what changed because of it.",
    });
  }
  if (words < 300) {
    return check({
      ...base,
      status: "warn",
      points: 8,
      severity: "medium",
      detail: `About ${words} words, which is on the short side.`,
      fix: "Add more detail to your recent roles. Most strong resumes have 300 to 1,000 words.",
    });
  }
  if (words <= 1000) {
    return check({ ...base, status: "pass", points: 15, severity: "low", detail: `About ${words} words.` });
  }
  if (words <= 1400) {
    return check({
      ...base,
      status: "warn",
      points: 10,
      severity: "low",
      detail: `About ${words} words, which is on the long side.`,
      fix: "Shorten older roles to one or two lines so the most relevant work stands out. Aim for two pages at most.",
    });
  }
  return check({
    ...base,
    status: "warn",
    points: 5,
    severity: "medium",
    detail: `About ${words} words, which is long.`,
    fix: "Cut it to two pages: keep the last ten years in detail and summarise older roles in one line each.",
  });
}

function formattingChecks(text: string, profile: StructuredProfile): AtsCheck[] {
  const odd = countOddCharacters(text);
  const ratio = fragmentRatio(text);
  const roles = profile.experience.filter((e) => e.title || e.company);
  const withDates = roles.filter((r) => r.start).length;
  const withBullets = roles.filter((r) => r.bullets.length > 0).length;

  const characters = check({
    id: "format_characters",
    category: "formatting",
    label: "Special characters",
    status: odd === 0 ? "pass" : odd <= 5 ? "warn" : "fail",
    points: odd === 0 ? 5 : odd <= 5 ? 3 : 0,
    maxPoints: 5,
    severity: odd > 5 ? "medium" : "low",
    detail: odd === 0 ? "No unreadable symbols found." : `${odd} symbols could not be read as text.`,
    fix: "Replace icons and decorative symbols (for example phone or email icons) with plain words.",
  });

  const layout =
    ratio === null
      ? check({
          id: "format_layout",
          category: "formatting",
          label: "Layout",
          status: "skipped",
          points: 0,
          maxPoints: 7,
          severity: "low",
          detail: "Too little text to judge the layout.",
        })
      : check({
          id: "format_layout",
          category: "formatting",
          label: "Layout",
          status: ratio <= 0.45 ? "pass" : ratio <= 0.6 ? "warn" : "fail",
          points: ratio <= 0.45 ? 7 : ratio <= 0.6 ? 3 : 0,
          maxPoints: 7,
          severity: ratio > 0.6 ? "high" : "medium",
          detail:
            ratio <= 0.45
              ? "The text reads in a clear order."
              : "Much of the text comes out in short fragments, which usually means columns, tables or text boxes.",
          fix: "Use a single-column layout without tables, text boxes or graphics, so systems read it in order.",
        });

  const dates =
    roles.length === 0
      ? check({
          id: "format_dates",
          category: "formatting",
          label: "Dates",
          status: "skipped",
          points: 0,
          maxPoints: 4,
          severity: "low",
          detail: "No roles to check.",
        })
      : check({
          id: "format_dates",
          category: "formatting",
          label: "Dates",
          status: withDates === roles.length ? "pass" : withDates > 0 ? "warn" : "fail",
          points: withDates === roles.length ? 4 : withDates > 0 ? 2 : 0,
          maxPoints: 4,
          severity: "medium",
          detail:
            withDates === roles.length
              ? "Every role has dates."
              : `${roles.length - withDates} of ${roles.length} roles have no start date.`,
          fix: 'Give every role a start and end date in the same format, for example "Mar 2021 to Present".',
        });

  const bullets =
    roles.length === 0
      ? check({
          id: "format_bullets",
          category: "formatting",
          label: "Role descriptions",
          status: "skipped",
          points: 0,
          maxPoints: 4,
          severity: "low",
          detail: "No roles to check.",
        })
      : check({
          id: "format_bullets",
          category: "formatting",
          label: "Role descriptions",
          status: withBullets === roles.length ? "pass" : withBullets > 0 ? "warn" : "fail",
          points: withBullets === roles.length ? 4 : withBullets > 0 ? 2 : 0,
          maxPoints: 4,
          severity: "medium",
          detail:
            withBullets === roles.length
              ? "Every role describes what you did."
              : `${roles.length - withBullets} of ${roles.length} roles have no description.`,
          fix: "Under each role, add short bullet points about what you did and the results.",
        });

  return [characters, layout, dates, bullets];
}

function keywordChecks(
  input: AtsInput,
  haystack: string,
): { checks: AtsCheck[]; keywords: AtsKeywords | null } {
  if (input.job) {
    const terms = extractJobKeywords(input.job.title, input.job.description);
    if (terms.length === 0) {
      return {
        keywords: null,
        checks: [
          check({
            id: "keywords_job",
            category: "keywords",
            label: "Keywords from the job",
            status: "skipped",
            points: 0,
            maxPoints: 25,
            severity: "low",
            detail: "This job posting has too little text to compare.",
          }),
        ],
      };
    }
    const found = terms.filter((t) => mentions(haystack, t));
    const missing = terms.filter((t) => !found.includes(t));
    const coverage = found.length / terms.length;
    const status: AtsStatus = coverage >= ATS.fullCoverage ? "pass" : coverage >= 0.4 ? "warn" : "fail";
    return {
      keywords: { source: "job", found, missing },
      checks: [
        check({
          id: "keywords_job",
          category: "keywords",
          label: "Keywords from the job",
          status,
          points: Math.round(25 * Math.min(1, coverage / ATS.fullCoverage)),
          maxPoints: 25,
          severity: status === "fail" ? "high" : "medium",
          detail: `Your resume uses ${found.length} of ${terms.length} keywords from this job posting.`,
          fix: `Where they are true for you, use the posting's own words: ${missing.slice(0, 8).join(", ")}. Never add skills you do not have.`,
        }),
      ],
    };
  }

  const roles = input.targetRoles.map((r) => r.trim()).filter(Boolean);
  const matched = roles.filter((role) => {
    const words = (role.match(/[\p{L}\p{N}][\p{L}\p{N}+#]*/gu) ?? []).filter(isKeywordToken);
    return words.length > 0 && words.every((w) => mentions(haystack, w));
  });
  const roleCheck =
    roles.length === 0
      ? check({
          id: "keywords_roles",
          category: "keywords",
          label: "Target job titles",
          status: "skipped",
          points: 0,
          maxPoints: 15,
          severity: "low",
          detail: "Add target roles in your preferences to check this.",
        })
      : check({
          id: "keywords_roles",
          category: "keywords",
          label: "Target job titles",
          status: matched.length ? "pass" : "fail",
          points: matched.length ? 15 : 0,
          maxPoints: 15,
          severity: "high",
          detail: matched.length
            ? `Your resume uses the words of ${matched.length} of your ${roles.length} target ${roles.length === 1 ? "role" : "roles"}.`
            : "Your resume does not use the words of any of your target roles.",
          fix: `Systems search for job titles. If your experience fits, use the words of the role you want (${roles.slice(0, 3).join(", ")}) in your headline or summary.`,
        });

  const skills = input.profile.skills.length;
  const skillsCheck = check({
    id: "keywords_skills",
    category: "keywords",
    label: "Number of skills",
    status: skills >= 8 ? "pass" : skills >= 4 ? "warn" : "fail",
    points: skills >= 8 ? 10 : skills >= 4 ? 5 : 0,
    maxPoints: 10,
    severity: skills >= 4 ? "low" : "medium",
    detail: `${skills} ${skills === 1 ? "skill" : "skills"} listed.`,
    fix: "List at least eight specific skills you really use, such as tools, languages and methods. Systems match on these words.",
  });

  return {
    keywords: roles.length
      ? { source: "target_roles", found: matched, missing: roles.filter((r) => !matched.includes(r)) }
      : null,
    checks: [roleCheck, skillsCheck],
  };
}

/** Runs every check and returns the score from 0 to 100. */
export function scoreResume(input: AtsInput): AtsScore {
  const p = input.profile;
  // Keywords count when they are in the text or in the reviewed details (the user may have corrected them).
  const haystack = searchable(
    [
      input.text,
      p.headline,
      p.summary,
      ...p.skills,
      ...p.experience.flatMap((e) => [e.title, e.company, ...e.bullets]),
      ...p.projects.flatMap((x) => [x.name, x.description]),
      ...p.certifications,
    ].join("\n"),
  );
  const words = countWords(input.text);
  const keywords = keywordChecks(input, haystack);
  const checks = [
    ...contactChecks(input.text, p),
    ...sectionChecks(p),
    lengthCheck(words),
    ...formattingChecks(input.text, p),
    ...keywords.checks,
  ];
  const applied = checks.filter((c) => c.status !== "skipped");
  const max = applied.reduce((sum, c) => sum + c.maxPoints, 0);
  const earned = applied.reduce((sum, c) => sum + c.points, 0);
  const score = max === 0 ? 0 : Math.round((earned / max) * 100);
  return { score, checks, keywords: keywords.keywords, words };
}

export function scoreLabel(score: number): string {
  if (score >= 80) return "Strong";
  if (score >= 60) return "Fair";
  return "Needs work";
}

// ---------------------------------------------------------------------------------------------------
// Stored report (ats_checks.report)

export type SuggestionsStatus = "done" | "unavailable" | "failed";

export const atsReportSchema = z.object({
  version: z.literal(1),
  checks: z.array(
    z.object({
      id: z.string(),
      category: z.enum(["contact", "sections", "length", "formatting", "keywords"]),
      label: z.string(),
      status: z.enum(["pass", "warn", "fail", "skipped"]),
      points: z.number(),
      maxPoints: z.number(),
      severity: z.enum(["high", "medium", "low"]),
      detail: z.string(),
      fix: z.string().nullable(),
    }),
  ),
  keywords: z
    .object({
      source: z.enum(["job", "target_roles"]),
      found: z.array(z.string()),
      missing: z.array(z.string()),
    })
    .nullable(),
  words: z.number(),
  job: z.object({ id: z.string(), title: z.string(), company: z.string() }).nullable(),
  suggestions: z.array(z.string()),
  suggestionsStatus: z.enum(["done", "unavailable", "failed"]),
});
export type AtsReport = z.infer<typeof atsReportSchema>;
