// GENERATED from src/lib/leads/ingest.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { LEADS } from "./constants.ts";
import { signalAgeDays } from "./leads-score.ts";
import { httpsUrl } from "./http.ts";
import type { LeadFeed, LeadSignal } from "./leads-feed-types.ts";

/**
 * Runs the signal feeds and saves their signals as company leads (task T38, D-066). Signals without a date or
 * an https link, dated in the future, or older than LEADS.maxSignalAgeDays are dropped before saving. Signals
 * for the same company (same domain, or same name when there is no domain) are merged into the newest one,
 * filling in details the others had; the database then keeps one lead per company across feeds and runs.
 * One failing feed never stops the others.
 */

export interface LeadIngestStore {
  ingest(signals: LeadSignal[]): Promise<{ saved: number; skipped: number }>;
}

export interface LeadRefreshSummary {
  feeds: Array<{ id: string; fetched: number; kept: number; errors: string[] }>;
  saved: number;
  skipped: number;
}

/** A signal that may be shown: dated (not in the future), recent, linked and with a one-line summary. */
export function keepSignal(signal: LeadSignal, now: Date): boolean {
  const age = signalAgeDays(signal.date, now);
  if (age === null || age < 0 || age > LEADS.maxSignalAgeDays) return false;
  if (!httpsUrl(signal.sourceUrl) || signal.sourceUrl.length > 500) return false;
  const summary = signal.summary.trim();
  return (
    summary.length > 0 && summary.length <= 200 && !/[\r\n]/.test(summary) && !!signal.companyName.trim()
  );
}

function keyOf(signal: LeadSignal): string {
  return signal.domain ? `d:${signal.domain.toLowerCase()}` : `n:${signal.companyName.trim().toLowerCase()}`;
}

/** One signal per company: the newest, with empty details filled in from the others. */
export function mergeSignals(signals: LeadSignal[]): LeadSignal[] {
  const byKey = new Map<string, LeadSignal>();
  for (const s of signals) {
    const key = keyOf(s);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, s);
      continue;
    }
    const [newer, older] = s.date > prev.date ? [s, prev] : [prev, s];
    byKey.set(key, {
      ...newer,
      description: newer.description ?? older.description,
      location: newer.location ?? older.location,
      tags: newer.tags?.length ? newer.tags : older.tags,
      founders: newer.founders?.length ? newer.founders : older.founders,
    });
  }
  return [...byKey.values()];
}

export async function refreshLeads(input: {
  feeds: LeadFeed[];
  store: LeadIngestStore;
  now?: Date;
  chunkSize?: number;
}): Promise<LeadRefreshSummary> {
  const now = input.now ?? new Date();
  const summary: LeadRefreshSummary = { feeds: [], saved: 0, skipped: 0 };
  const all: LeadSignal[] = [];
  for (const feed of input.feeds) {
    if (!feed.terms.allowedOn) {
      summary.feeds.push({ id: feed.id, fetched: 0, kept: 0, errors: ["terms_not_allowed"] });
      continue;
    }
    try {
      const result = await feed.fetch(now);
      const kept = result.signals.filter((s) => keepSignal(s, now));
      all.push(...kept);
      summary.feeds.push({
        id: feed.id,
        fetched: result.signals.length,
        kept: kept.length,
        errors: result.errors,
      });
    } catch {
      summary.feeds.push({ id: feed.id, fetched: 0, kept: 0, errors: ["feed_failed"] });
    }
  }
  const merged = mergeSignals(all);
  const size = Math.max(1, input.chunkSize ?? LEADS.feedChunkSize);
  for (let i = 0; i < merged.length; i += size) {
    const result = await input.store.ingest(merged.slice(i, i + size));
    summary.saved += result.saved;
    summary.skipped += result.skipped;
  }
  return summary;
}
