import { emptyProfile, type StructuredProfile } from "@/lib/ai/schemas/profile";
import { cleanProfile } from "@/lib/documents/resume-structure";
import { csvRecords, stripBom } from "./csv";
import { readZipFiles, ZipError } from "./zip";

/**
 * Deterministic parsing of the LinkedIn data export (task T10, Architecture 5.2): no AI involved.
 * Only the profile files are read. Address, birth date, phone numbers, messages and connections are never
 * read or stored (data minimisation, PRD 12).
 */

export const EXPORT_FILES = {
  profile: "Profile.csv",
  positions: "Positions.csv",
  education: "Education.csv",
  skills: "Skills.csv",
  projects: "Projects.csv",
  certifications: "Certifications.csv",
  emails: "Email Addresses.csv",
} as const;

/** Largest single CSV we decompress. The profile files are a few kilobytes. */
const MAX_CSV_BYTES = 2 * 1024 * 1024;

export const EXPORT_MESSAGES = {
  notExport:
    "This does not look like a LinkedIn data export. Upload the ZIP file LinkedIn sent you, or one of its CSV files such as Positions.csv.",
  damaged: "This ZIP file could not be opened. Download the export from LinkedIn again and retry.",
} as const;

export class LinkedInExportError extends Error {}

type Csvs = Partial<Record<keyof typeof EXPORT_FILES, string>>;

const get = (row: Record<string, string>, ...keys: string[]) => {
  for (const key of keys) if (row[key]) return row[key];
  return "";
};

/** "Websites" in Profile.csv looks like "[PORTFOLIO:https://a.example,OTHER:https://b.example]". */
function websites(value: string): string[] {
  return value.match(/https?:\/\/[^\s,\]]+/g) ?? [];
}

function bullets(description: string): string[] {
  return description
    .split(/\r?\n|\s*•\s*/)
    .map((line) => line.replace(/^[-*]\s*/, "").trim())
    .filter(Boolean);
}

export function profileFromExportCsvs(csvs: Csvs): StructuredProfile {
  const profile = emptyProfile();

  const me = csvs.profile ? csvRecords(csvs.profile)[0] : undefined;
  if (me) {
    profile.contact.name = [get(me, "First Name"), get(me, "Last Name")].filter(Boolean).join(" ");
    profile.contact.location = get(me, "Geo Location", "Location");
    profile.contact.links = websites(get(me, "Websites"));
    profile.headline = get(me, "Headline");
    profile.summary = get(me, "Summary");
  }

  if (csvs.emails) {
    const rows = csvRecords(csvs.emails);
    const primary = rows.find((r) => /^yes$/i.test(r.Primary ?? "")) ?? rows[0];
    profile.contact.email = primary ? get(primary, "Email Address") : "";
  }

  if (csvs.positions) {
    profile.experience = csvRecords(csvs.positions).map((r) => ({
      company: get(r, "Company Name"),
      title: get(r, "Title"),
      location: get(r, "Location"),
      start: get(r, "Started On"),
      end: get(r, "Finished On") || "Present",
      bullets: bullets(get(r, "Description")),
    }));
  }

  if (csvs.education) {
    profile.education = csvRecords(csvs.education).map((r) => ({
      institution: get(r, "School Name"),
      degree: get(r, "Degree Name"),
      field: "",
      start: get(r, "Start Date"),
      end: get(r, "End Date"),
    }));
  }

  if (csvs.skills) profile.skills = csvRecords(csvs.skills).map((r) => get(r, "Name"));

  if (csvs.projects) {
    profile.projects = csvRecords(csvs.projects).map((r) => ({
      name: get(r, "Title"),
      description: get(r, "Description"),
      link: get(r, "Url"),
    }));
  }

  if (csvs.certifications) {
    profile.certifications = csvRecords(csvs.certifications).map((r) =>
      [get(r, "Name"), get(r, "Authority")].filter(Boolean).join(", "),
    );
  }

  return cleanProfile(profile);
}

/** A single CSV is recognised by its header row, whatever the file was renamed to. */
function identifyCsv(text: string): keyof typeof EXPORT_FILES | null {
  const header = stripBom(text).split(/\r?\n/)[0] ?? "";
  const has = (...cols: string[]) => cols.every((c) => header.includes(c));
  if (has("Company Name", "Title")) return "positions";
  if (has("School Name")) return "education";
  if (has("First Name", "Last Name")) return "profile";
  if (has("Email Address")) return "emails";
  if (has("Authority")) return "certifications";
  if (has("Title", "Url")) return "projects";
  if (/^"?Name"?\s*$/.test(header)) return "skills";
  return null;
}

/** Plain text version of the profile, stored as `parsed_text` (the source for later honesty checks). */
export function profileToText(p: StructuredProfile): string {
  const lines: string[] = [];
  const push = (...values: string[]) => lines.push(values.filter(Boolean).join(" | "));
  push(p.contact.name, p.contact.location);
  push(p.headline);
  if (p.summary) lines.push("", p.summary);
  if (p.experience.length) lines.push("", "Experience");
  for (const e of p.experience) {
    push(e.title, e.company, e.location, [e.start, e.end].filter(Boolean).join(" - "));
    lines.push(...e.bullets.map((b) => `- ${b}`));
  }
  if (p.education.length) lines.push("", "Education");
  for (const e of p.education) push(e.institution, e.degree, [e.start, e.end].filter(Boolean).join(" - "));
  if (p.skills.length) lines.push("", "Skills", p.skills.join(", "));
  if (p.projects.length) lines.push("", "Projects");
  for (const x of p.projects) push(x.name, x.description, x.link);
  if (p.certifications.length) lines.push("", "Certifications", ...p.certifications);
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Reads a LinkedIn export ZIP, or one of its CSV files, into a structured profile. */
export async function parseLinkedInExport(
  bytes: Uint8Array,
  kind: "zip" | "csv",
): Promise<{ profile: StructuredProfile; text: string }> {
  let csvs: Csvs = {};
  if (kind === "zip") {
    let files: Map<string, string>;
    try {
      files = await readZipFiles(bytes, Object.values(EXPORT_FILES), MAX_CSV_BYTES);
    } catch (error) {
      // A damaged archive surfaces as ZipError, or as TypeError from the decompressor.
      if (error instanceof ZipError || error instanceof TypeError) {
        throw new LinkedInExportError(EXPORT_MESSAGES.damaged);
      }
      throw error;
    }
    for (const [key, name] of Object.entries(EXPORT_FILES) as Array<[keyof typeof EXPORT_FILES, string]>) {
      const text = files.get(name);
      if (text) csvs[key] = text;
    }
  } else {
    const text = new TextDecoder().decode(bytes);
    const which = identifyCsv(text);
    if (which) csvs = { [which]: text };
  }
  const profile = profileFromExportCsvs(csvs);
  const text = profileToText(profile);
  if (!text) throw new LinkedInExportError(EXPORT_MESSAGES.notExport);
  return { profile, text };
}
