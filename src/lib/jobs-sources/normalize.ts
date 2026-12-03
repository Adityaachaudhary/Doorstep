import { normalizeText } from "@/lib/utils";
import type { ExperienceLevel, JobType, WorkMode } from "@/types/domain";

/** sha-256 hex using Web Crypto (runs on Node, Deno and edge runtimes). */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Deterministic hash used to merge duplicate postings across sources. */
export async function dedupeHash(job: {
  companyName: string;
  title: string;
  location?: string;
}): Promise<string> {
  return sha256Hex([job.companyName, job.title, job.location ?? ""].map(normalizeText).join("|"));
}

/** Very small HTML to text conversion. Job descriptions are untrusted: never render them as HTML. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

export function inferWorkMode(text: string): WorkMode | undefined {
  const t = text.toLowerCase();
  if (/\bhybrid\b/.test(t)) return "hybrid";
  if (/\b(remote|work from home|wfh|anywhere)\b/.test(t)) return "remote";
  if (/\b(on-?site|in[- ]office|in office)\b/.test(t)) return "onsite";
  return undefined;
}

export function inferJobType(text: string): JobType | undefined {
  const t = text.toLowerCase();
  if (/\b(intern|internship)\b/.test(t)) return "internship";
  if (/\b(contract|contractor|freelance)\b/.test(t)) return "contract";
  if (/\bpart[- ]time\b/.test(t)) return "part_time";
  if (/\bfull[- ]time\b/.test(t)) return "full_time";
  return undefined;
}

/** Best-effort from the title first, then description. Returns undefined when unclear. */
export function inferExperienceLevel(title: string, description = ""): ExperienceLevel | undefined {
  const t = title.toLowerCase();
  if (/\b(intern|internship|trainee|student)\b/.test(t)) return "student";
  if (/\b(junior|jr\.?|entry|associate|graduate|fresher)\b/.test(t)) return "entry";
  if (/\b(senior|sr\.?|lead|principal|staff|head|director|manager)\b/.test(t)) return "senior";
  if (/\b(mid|intermediate)\b/.test(t)) return "mid";
  const d = description.toLowerCase();
  const years = d.match(/(\d+)\s*\+?\s*(?:-|to)?\s*(\d+)?\s*years?/);
  if (years?.[1]) {
    const n = Number(years[1]);
    if (n <= 1) return "entry";
    if (n <= 4) return "mid";
    return "senior";
  }
  return undefined;
}
