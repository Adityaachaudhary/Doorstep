// GENERATED from src/lib/leads/score.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { LEADS } from "./constants.ts";
import { mentionsSkill } from "./score.ts";
import type { Preferences, SearchProfile } from "./search-profile.ts";

/**
 * Scoring company leads against a user's profile (task T37, D-058). Deterministic, like the job scorer. A lead
 * has no job title, so it is scored on what the company does (its description and tags) against the user's
 * skills and target roles, on location, and on how recent its signal is. The contact side: a lead whose
 * least-contacted person got `busyRecipientSends` or more emails from Doorstep users in 30 days is ranked
 * lower, and from `hiddenRecipientSends` it is not offered at all ("less crowded" founders).
 */

export type SignalKind = "funding" | "yc_batch" | "hiring_post" | "launch" | "news";

export interface ScorableLead {
  id: string;
  company: string;
  description: string;
  location: string | null;
  tags: string[];
  signalKind: SignalKind;
  /** YYYY-MM-DD. */
  signalDate: string;
  /** Valid, not suppressed contacts at the company. */
  validContacts: number;
  /** The fewest emails any of those contacts got from Doorstep users in the last 30 days. */
  minLoad: number;
}

export interface LeadScore {
  score: number;
  reasons: string[];
}

const W = { skills: 45, roles: 15, location: 20, recency: 20 } as const;

const DAY = 86_400_000;

export function signalAgeDays(signalDate: string, now: Date): number | null {
  const t = Date.parse(`${signalDate}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  return Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - t) / DAY);
}

function recency(days: number): number {
  if (days <= 7) return 1;
  if (days <= 14) return 0.8;
  if (days <= 30) return 0.6;
  return 0.3;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w.length > 2 && !["and", "the", "for", "with", "senior", "junior", "lead"].includes(w));

/** Null when the lead must not be offered: signal too old or undated, no contact, or every contact too busy. */
export function scoreLead(
  lead: ScorableLead,
  profile: SearchProfile,
  preferences: Preferences,
  now: Date = new Date(),
): LeadScore | null {
  const age = signalAgeDays(lead.signalDate, now);
  if (age === null || age < -1 || age > LEADS.maxSignalAgeDays) return null;
  if (lead.validContacts <= 0 || lead.minLoad >= LEADS.hiddenRecipientSends) return null;

  const reasons: string[] = [];
  const haystack = `${lead.description} ${lead.tags.join(" ")}`.toLowerCase();

  const topSkills = profile.skills.slice(0, 12);
  const matched = topSkills.filter((s) => mentionsSkill(haystack, s));
  const skillFactor =
    topSkills.length === 0 ? 0 : Math.min(1, matched.length / Math.min(topSkills.length, 4));
  if (matched.length > 0) reasons.push(`Works with ${matched.slice(0, 4).join(", ")}`);

  const roleWords = new Set(profile.titles.flatMap(words));
  const roleHits = [...new Set(words(haystack))].filter((w) => roleWords.has(w));
  const roleFactor = roleWords.size === 0 ? 0 : Math.min(1, roleHits.length / 2);
  if (roleHits.length > 0) reasons.push("Describes work like your target roles");

  const locations = preferences.targetLocations.map((l) => l.toLowerCase());
  const wantsRemote = locations.includes("remote") || preferences.workModes.includes("remote");
  const where = (lead.location ?? "").toLowerCase();
  let locationFactor = 0.5;
  if (locations.length > 0 && where) {
    locationFactor =
      locations.some((l) => l !== "remote" && where.includes(l)) || (wantsRemote && where.includes("remote"))
        ? 1
        : 0;
  }
  if (locationFactor === 1) reasons.push("Location fits your preferences");

  const fresh = recency(Math.max(0, age));
  if (fresh >= 0.8) reasons.push("Recent news");

  let total = skillFactor * W.skills + roleFactor * W.roles + locationFactor * W.location + fresh * W.recency;
  if (lead.minLoad >= LEADS.busyRecipientSends) total -= LEADS.busyPenalty;
  else reasons.push("Few job seekers have written to them lately");

  return { score: Math.round(Math.max(0, Math.min(100, total))), reasons };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "12 Dec 2026" (UTC); "" for a bad date. */
export function formatSignalDate(signalDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(signalDate);
  if (!m) return "";
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : "";
}

const KIND_LABELS: Record<SignalKind, string> = {
  funding: "Funding",
  yc_batch: "Y Combinator",
  hiring_post: "Hiring post",
  launch: "Launch",
  news: "News",
};

export function signalKindLabel(kind: string): string {
  return KIND_LABELS[kind as SignalKind] ?? "News";
}

/** Why the lead is shown, for the list and the draft prompt: "Raised a Series A (12 Dec 2026)". */
export function signalLine(summary: string, signalDate: string): string {
  const date = formatSignalDate(signalDate);
  const text = summary.trim().replace(/[.\s]+$/, "");
  return date ? `${text} (${date})` : text;
}
