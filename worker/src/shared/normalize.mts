// GENERATED from src/lib/jobs-sources/normalize.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { normalizeText } from "./text.mts";
import type { ExperienceLevel, JobType, WorkMode } from "./domain.mts";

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

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  hellip: "...",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  bull: "-",
};

/** Decodes HTML character references once (named, decimal and hex). Unknown names are left as they are. */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[ref.toLowerCase()] ?? match;
  });
}

/** Very small HTML to text conversion. Job descriptions are untrusted: never render them as HTML. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|li|ul|ol|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(text)
    .replace(/[ \t\u00a0]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Plain-text description ready to store: cut to the configured length. */
export function cleanDescription(text: string, maxChars: number): string {
  const trimmed = text.trim();
  return trimmed.length <= maxChars ? trimmed : `${trimmed.slice(0, maxChars).trimEnd()} [truncated]`;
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

const COUNTRY_CODES: Record<string, string> = {
  india: "IN",
  "united states": "US",
  "united states of america": "US",
  usa: "US",
  us: "US",
  "united kingdom": "GB",
  uk: "GB",
  "great britain": "GB",
  england: "GB",
  canada: "CA",
  germany: "DE",
  france: "FR",
  netherlands: "NL",
  ireland: "IE",
  spain: "ES",
  italy: "IT",
  poland: "PL",
  portugal: "PT",
  sweden: "SE",
  switzerland: "CH",
  austria: "AT",
  belgium: "BE",
  denmark: "DK",
  norway: "NO",
  finland: "FI",
  singapore: "SG",
  "united arab emirates": "AE",
  uae: "AE",
  "saudi arabia": "SA",
  australia: "AU",
  "new zealand": "NZ",
  japan: "JP",
  brazil: "BR",
  mexico: "MX",
  "south africa": "ZA",
};

/**
 * ISO 3166-1 alpha-2 code for a country name or code as job boards write it ("India", "USA", "in").
 * Returns undefined for names it does not know, so a wrong country is never stored.
 */
export function countryCode(value: string | null | undefined): string | undefined {
  const v = value?.trim().toLowerCase();
  if (!v) return undefined;
  if (COUNTRY_CODES[v]) return COUNTRY_CODES[v];
  if (/^[a-z]{2}$/.test(v)) return v.toUpperCase();
  return undefined;
}

/** The registrable host of an https link ("https://www.acme.io/jobs" gives "acme.io"), for contact lookups. */
export function domainOf(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    return u.hostname.toLowerCase().replace(/^www\./, "") || undefined;
  } catch {
    return undefined;
  }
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
