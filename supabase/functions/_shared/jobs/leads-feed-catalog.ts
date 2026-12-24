// GENERATED from src/lib/leads/feeds/catalog.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { SourceHttpOptions } from "./http.ts";
import { createHnLeadFeed, HN_TERMS } from "./leads-feed-hn.ts";
import { createNewsLeadFeed, NEWS_SITES } from "./leads-feed-news.ts";
import { createProductHuntLeadFeed, PRODUCT_HUNT_TERMS } from "./leads-feed-producthunt.ts";
import type { FeedTerms, LeadFeed } from "./leads-feed-types.ts";
import { createYcLeadFeed, YC_TERMS } from "./leads-feed-yc.ts";

/**
 * Which signal feeds run (T38). Off by default: a feed runs only when it is listed in LEAD_FEEDS_ENABLED
 * ("yc,hn,news,producthunt") AND its recorded terms allow Doorstep's use (`allowedOn` set). News sites are
 * picked one by one in LEAD_NEWS_SITES; Product Hunt also needs PRODUCT_HUNT_TOKEN.
 */

export const LEAD_FEED_IDS = ["yc", "hn", "news", "producthunt"] as const;
export type LeadFeedId = (typeof LEAD_FEED_IDS)[number];

/** Every feed's recorded terms, for Memory.md and tests. */
export function leadFeedTerms(): Array<{ id: string; terms: FeedTerms }> {
  return [
    { id: "yc", terms: YC_TERMS },
    { id: "hn", terms: HN_TERMS },
    ...NEWS_SITES.map((s) => ({ id: `news:${s.id}`, terms: s.terms })),
    { id: "producthunt", terms: PRODUCT_HUNT_TERMS },
  ];
}

export function parseList(value: string | undefined | null): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export interface BuiltFeeds {
  feeds: LeadFeed[];
  /** Feeds that were asked for but cannot run, with a short reason. */
  skipped: Array<{ id: string; reason: "terms_not_allowed" | "no_token" | "no_feed_url" | "unknown" }>;
}

export function buildLeadFeeds(opts: {
  enabled: string[];
  newsSites?: string[];
  productHuntToken?: string | null;
  http: SourceHttpOptions;
}): BuiltFeeds {
  const out: BuiltFeeds = { feeds: [], skipped: [] };
  const allowed = (id: string, terms: FeedTerms): boolean => {
    if (terms.allowedOn) return true;
    out.skipped.push({ id, reason: "terms_not_allowed" });
    return false;
  };
  for (const id of new Set(opts.enabled)) {
    if (id === "yc") {
      if (allowed(id, YC_TERMS)) out.feeds.push(createYcLeadFeed({ http: opts.http }));
    } else if (id === "hn") {
      if (allowed(id, HN_TERMS)) out.feeds.push(createHnLeadFeed({ http: opts.http }));
    } else if (id === "producthunt") {
      if (!allowed(id, PRODUCT_HUNT_TERMS)) continue;
      if (!opts.productHuntToken) out.skipped.push({ id, reason: "no_token" });
      else out.feeds.push(createProductHuntLeadFeed({ http: opts.http, token: opts.productHuntToken }));
    } else if (id === "news") {
      for (const siteId of new Set(opts.newsSites ?? [])) {
        const site = NEWS_SITES.find((s) => s.id === siteId);
        const feedId = `news:${siteId}`;
        if (!site) out.skipped.push({ id: feedId, reason: "unknown" });
        else if (!allowed(feedId, site.terms)) continue;
        else if (!site.feedUrl) out.skipped.push({ id: feedId, reason: "no_feed_url" });
        else out.feeds.push(createNewsLeadFeed({ http: opts.http, site }));
      }
    } else {
      out.skipped.push({ id, reason: "unknown" });
    }
  }
  return out;
}
