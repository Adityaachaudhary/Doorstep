import { emptyProfile, type StructuredProfile } from "@/lib/ai/schemas/profile";

/**
 * Resume details read from pasted text with fixed rules and no AI (task T44, the public ATS checker). Signed-in
 * checks use the details the user reviewed instead; this is a quick, rougher reading of the same sections:
 * name, email, phone, a summary, roles (lines with a date range), education, skills, projects and
 * certifications under their usual headings.
 */

type Section = "summary" | "experience" | "education" | "skills" | "projects" | "certifications" | null;

const HEADINGS: Array<[Exclude<Section, null>, RegExp]> = [
  ["summary", /^(professional\s+)?(summary|profile|objective|about( me)?)$/i],
  ["experience", /^(work\s+|professional\s+)?(experience|employment( history)?|work history|internships?)$/i],
  ["education", /^(education|academics?|qualifications?|academic background)$/i],
  ["skills", /^((technical|key|core)\s+)?(skills|competencies|technologies|tech stack|tools)$/i],
  ["projects", /^(personal\s+|academic\s+|key\s+)?projects$/i],
  ["certifications", /^(certifications?|certificates?|licenses?( and certifications)?|courses)$/i],
];

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE = /(\+?\d[\d\s().-]{8,}\d)/;
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DATE = `((${MONTH}\\s+)?(19|20)\\d{2}|\\d{1,2}/(19|20)\\d{2})`;
const RANGE = new RegExp(`${DATE}\\s*(-|–|—|to)\\s*(${DATE}|present|current|now|till date)`, "i");
const BULLET = /^\s*([-•*▪●◦]|\d+[.)])\s+/;

function headingOf(line: string): Section {
  const clean = line
    .replace(/[:\s]+$/, "")
    .replace(/^[#*\s]+/, "")
    .trim();
  if (clean.length > 40) return null;
  for (const [section, re] of HEADINGS) if (re.test(clean)) return section;
  return null;
}

export function profileFromText(raw: string): StructuredProfile {
  const profile = emptyProfile();
  const lines = raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim());
  const email = EMAIL.exec(raw)?.[0] ?? "";
  const phone = PHONE.exec(raw.replace(EMAIL, " "))?.[1]?.trim() ?? "";
  profile.contact.email = email;
  profile.contact.phone = phone.replace(/\D/g, "").length >= 10 ? phone : "";

  // The name: the first short line near the top that is not contact details or a heading.
  for (const line of lines.slice(0, 5)) {
    if (!line || EMAIL.test(line) || PHONE.test(line) || headingOf(line) || /https?:|www\./i.test(line))
      continue;
    if (line.split(" ").length <= 5 && /^[\p{L}][\p{L} .'-]+$/u.test(line)) profile.contact.name = line;
    break;
  }

  let section: Section = null;
  const summary: string[] = [];
  for (const line of lines) {
    if (!line) continue;
    const heading = headingOf(line);
    if (heading) {
      section = heading;
      continue;
    }
    const text = line.replace(BULLET, "").trim();
    if (!text) continue;
    if (section === "summary") summary.push(text);
    else if (section === "experience") {
      const last = profile.experience.at(-1);
      if (RANGE.test(text) || !last) {
        profile.experience.push({
          title: text
            .replace(RANGE, "")
            .replace(/[|,–—-]\s*$/, "")
            .trim()
            .slice(0, 120),
          company: "",
          location: "",
          start: "",
          end: "",
          bullets: [],
        });
      } else last.bullets.push(text);
    } else if (section === "education") {
      if (
        /(university|college|institute|school|iit|nit|b\.?tech|b\.?e\b|bachelor|master|m\.?tech|mba|b\.?sc|m\.?sc|ph\.?d|diploma|degree)/i.test(
          text,
        )
      ) {
        profile.education.push({
          institution: text.slice(0, 160),
          degree: "",
          field: "",
          start: "",
          end: "",
        });
      }
    } else if (section === "skills") {
      for (const skill of text.replace(/^[^:]{1,30}:\s*/, "").split(/[,;|•·]/)) {
        const s = skill.trim();
        if (s && s.length <= 40) profile.skills.push(s);
      }
    } else if (section === "projects") {
      if (BULLET.test(line) && profile.projects.length) {
        const p = profile.projects.at(-1)!;
        p.description = `${p.description} ${text}`.trim();
      } else profile.projects.push({ name: text.slice(0, 120), description: "", link: "" });
    } else if (section === "certifications") profile.certifications.push(text.slice(0, 160));
  }
  profile.summary = summary.join(" ").slice(0, 1200);
  profile.skills = [...new Set(profile.skills)].slice(0, 60);
  return profile;
}
