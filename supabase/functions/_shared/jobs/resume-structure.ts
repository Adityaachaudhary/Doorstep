// GENERATED from src/lib/documents/resume-structure.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { structuredProfileSchema, type StructuredProfile } from "./profile-schema.ts";

/**
 * Pure helpers around the resume structuring step (task T09). No I/O, so they are unit tested directly.
 */

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// A run of digits with optional +, spaces, dots, dashes and brackets that holds 8 to 15 digits.
const PHONE = /(?<![\w/])\+?\(?\d[\d\s().-]{6,}\d(?![\w/])/g;

function digitCount(value: string): number {
  return value.replace(/\D/g, "").length;
}

/** Looks like a year range ("2019 - 2022") or a date, not a phone number. */
function looksLikeDates(value: string): boolean {
  return (
    /^\(?\d{4}\)?\s*[-–.\/]\s*\(?\d{2,4}\)?$/.test(value.trim()) ||
    /\b(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}\b/.test(value)
  );
}

/**
 * Takes the email address and phone number out of the text before it is sent to the model
 * (rules.md section 8), returning the first of each so code can fill in the contact details.
 */
export function redactContactDetails(text: string): { text: string; email: string; phone: string } {
  let email = "";
  let phone = "";
  const withoutEmails = text.replace(EMAIL, (match) => {
    email ||= match;
    return "[email]";
  });
  const redacted = withoutEmails.replace(PHONE, (match) => {
    const digits = digitCount(match);
    if (digits < 8 || digits > 15 || looksLikeDates(match)) return match;
    phone ||= match.trim();
    return "[phone]";
  });
  return { text: redacted, email, phone };
}

/** Model output can hold nulls where the schema expects strings or lists. Drop them so defaults apply. */
export function dropNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter((v) => v !== null).map(dropNulls);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, dropNulls(v)]),
    );
  }
  return value;
}

const tidy = (value: string) => value.replace(/\s+/g, " ").trim();
const tidyList = (values: string[]) => {
  const seen = new Set<string>();
  return values.map(tidy).filter((v) => {
    const key = v.toLowerCase();
    if (!v || v === "[email]" || v === "[phone]" || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
const hasAny = (entry: Record<string, unknown>) =>
  Object.values(entry).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)));

/** Trims text, removes empty entries and repeated list items. */
export function cleanProfile(profile: StructuredProfile): StructuredProfile {
  return {
    contact: {
      name: tidy(profile.contact.name),
      email: tidy(profile.contact.email),
      phone: tidy(profile.contact.phone),
      location: tidy(profile.contact.location),
      links: tidyList(profile.contact.links),
    },
    headline: tidy(profile.headline),
    summary: profile.summary.trim(),
    experience: profile.experience
      .map((e) => ({
        company: tidy(e.company),
        title: tidy(e.title),
        location: tidy(e.location),
        start: tidy(e.start),
        end: tidy(e.end),
        bullets: tidyList(e.bullets),
      }))
      .filter(hasAny),
    education: profile.education
      .map((e) => ({
        institution: tidy(e.institution),
        degree: tidy(e.degree),
        field: tidy(e.field),
        start: tidy(e.start),
        end: tidy(e.end),
      }))
      .filter(hasAny),
    skills: tidyList(profile.skills),
    projects: profile.projects
      .map((p) => ({ name: tidy(p.name), description: p.description.trim(), link: tidy(p.link) }))
      .filter(hasAny),
    certifications: tidyList(profile.certifications),
  };
}

/** Parses anything (model output, stored jsonb) into a clean profile; unknown shapes become empty. */
export function toStructuredProfile(value: unknown): StructuredProfile {
  const parsed = structuredProfileSchema.safeParse(dropNulls(value ?? {}));
  return cleanProfile(parsed.success ? parsed.data : structuredProfileSchema.parse({}));
}

const comparable = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Honesty check (rules.md section 8): employers, job titles and schools the model returned must appear in
 * the resume text. Anything that does not is returned so the editor can flag it for the user to check.
 */
export function findUnverifiedFacts(profile: StructuredProfile, sourceText: string): string[] {
  const source = ` ${comparable(sourceText)} `;
  const found = (value: string) => !value || source.includes(` ${comparable(value)} `);
  const facts = [
    ...profile.experience.flatMap((e) => [e.company, e.title]),
    ...profile.education.map((e) => e.institution),
  ];
  return [...new Set(facts.filter((fact) => fact && !found(fact)))];
}

/** Fills the contact details code found itself; values the model returned are never trusted for these. */
export function withContactDetails(
  profile: StructuredProfile,
  details: { email: string; phone: string },
): StructuredProfile {
  return { ...profile, contact: { ...profile.contact, email: details.email, phone: details.phone } };
}

/** True when the profile has nothing in it (never structured, or structuring was unavailable). */
export function isEmptyProfile(profile: StructuredProfile): boolean {
  const { contact, ...rest } = profile;
  return !hasAny({ ...contact, links: contact.links }) && !hasAny(rest);
}
