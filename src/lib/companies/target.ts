import { TARGET_COMPANIES } from "@/config/constants";
import { domainOf } from "@/lib/jobs-sources/normalize";
import type { DetectableAts } from "./ats-detect";

/**
 * Reads what the user pasted under Outreach (task T40): one company per line (or separated by commas or
 * semicolons), as a name ("Razorpay"), a domain ("razorpay.com") or a link ("https://razorpay.com/jobs/").
 * A link to a public ATS board (boards.greenhouse.io/acme, jobs.lever.co/acme, ...) is read as that board.
 * Nothing here fetches anything.
 */

export interface TargetEntry {
  /** What the user typed, trimmed. */
  input: string;
  domain?: string;
  name?: string;
  board?: { ats: DetectableAts; token: string };
}

const ATS_HOSTS: Array<{ host: RegExp; ats: DetectableAts }> = [
  { host: /^(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io$/, ats: "greenhouse" },
  { host: /^jobs\.lever\.co$/, ats: "lever" },
  { host: /^jobs\.ashbyhq\.com$/, ats: "ashby" },
  { host: /^apply\.workable\.com$/, ats: "workable" },
  { host: /^(?:careers|jobs)\.smartrecruiters\.com$/, ats: "smartrecruiters" },
];

const TOKEN = /^[A-Za-z0-9._-]{1,100}$/;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} .,&'()+-]{0,99}$/u;

function asUrl(text: string): URL | null {
  if (/\s/.test(text)) return null;
  if (!/^https?:\/\//i.test(text) && !/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(text)) return null;
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

/** The board behind a careers link on a known ATS host, or null. */
export function boardFromUrl(url: URL): { ats: DetectableAts; token: string } | null {
  const host = url.hostname.toLowerCase();
  const match = ATS_HOSTS.find((h) => h.host.test(host));
  if (!match) return null;
  // Greenhouse's embed link carries the board in ?for=<token>.
  const token = url.searchParams.get("for") ?? url.pathname.split("/").filter(Boolean)[0] ?? "";
  return TOKEN.test(token) ? { ats: match.ats, token } : null;
}

/** "acme-labs.io" -> "Acme Labs": a readable name for a domain the user gave without one. */
export function nameFromDomain(domain: string): string {
  const label = domain.split(".")[0] ?? domain;
  return label
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");
}

export function parseTargetEntry(raw: string): TargetEntry | null {
  // List markers from a pasted list ("- ", "* ", "1. ") are not part of the company.
  const input = raw
    .trim()
    .replace(/^(?:[-*•]|\d+[.)])\s+/, "")
    .trim();
  if (!input || input.length > TARGET_COMPANIES.maxInputChars) return null;
  const url = asUrl(input);
  if (url) {
    const board = boardFromUrl(url);
    if (board) return { input, board, name: board.token };
    // careers.acme.com and jobs.acme.com belong to acme.com.
    const host = domainOf(url.toString());
    const domain = host?.replace(/^(?:careers|jobs|apply|join|work|hiring)\.(?=[^.]+\.[^.]+)/, "");
    return domain ? { input, domain, name: nameFromDomain(domain) } : null;
  }
  return NAME.test(input) ? { input, name: input.replace(/\s+/g, " ") } : null;
}

export function parseTargetList(text: string, max: number = TARGET_COMPANIES.maxPerPaste) {
  const entries: TargetEntry[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const part of text.split(/[\n,;]+/)) {
    if (!part.trim()) continue;
    const entry = parseTargetEntry(part);
    if (!entry) {
      invalid.push(part.trim().slice(0, 60));
      continue;
    }
    const key = entry.board
      ? `b:${entry.board.ats}:${entry.board.token.toLowerCase()}`
      : entry.domain
        ? `d:${entry.domain}`
        : `n:${entry.name!.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (entries.length >= max) {
      skipped += 1;
      continue;
    }
    entries.push(entry);
  }
  return { entries, invalid, skipped };
}
