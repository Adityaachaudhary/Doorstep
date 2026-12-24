// GENERATED from src/lib/leads/feeds/types.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { SignalKind } from "./leads-score.ts";

/**
 * Signal feeds for company leads (task T38, D-066). A feed reads one public source and returns dated, linked
 * signals ("raised a Series A on 12 Dec", "in YC's Fall 2026 batch"). Every feed records the terms it was
 * checked against; a feed whose terms do not allow Doorstep's use (`allowedOn` null) never runs, even when it
 * is listed in LEAD_FEEDS_ENABLED. All text from a feed is untrusted: it is stored and shown as plain text and
 * reaches the AI only inside <data> tags.
 */

export interface FeedTerms {
  /** Where the terms were read. */
  url: string;
  /** YYYY-MM-DD. */
  readOn: string;
  summary: string;
  /** YYYY-MM-DD the use was found allowed (or permission was granted in writing). Null: the feed never runs. */
  allowedOn: string | null;
}

export interface LeadSignal {
  companyName: string;
  /** Lowercase host. Without one the signal attaches only to a company Doorstep already knows by name. */
  domain?: string;
  kind: SignalKind;
  /** YYYY-MM-DD. */
  date: string;
  /** One line, at most 200 characters ("Raised a $3M seed round"). */
  summary: string;
  /** An https link to the source (the article, the post, the directory page). */
  sourceUrl: string;
  /** The feed id ("yc", "hn", "news:<site>", "producthunt"). */
  source: string;
  description?: string;
  location?: string;
  tags?: string[];
  /** Names and titles only, never addresses. */
  founders?: Array<{ name: string; title?: string }>;
}

export interface FeedResult {
  signals: LeadSignal[];
  /** Short codes only ("http_429", "no_thread"), never response bodies. */
  errors: string[];
}

export interface LeadFeed {
  id: string;
  terms: FeedTerms;
  fetch(now: Date): Promise<FeedResult>;
}

/** YYYY-MM-DD in UTC, or null for an unreadable date. */
export function isoDay(value: string | number | Date | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  const t = date.getTime();
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

/** Collapses whitespace to one line and cuts it at `max` characters on a word boundary where possible. */
export function oneLine(text: string, max = 200): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
