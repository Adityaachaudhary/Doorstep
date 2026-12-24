// GENERATED from src/lib/leads/feeds/news.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { LEADS } from "./constants.ts";
import { failureReason, getText, httpsUrl, type SourceHttpOptions } from "./http.ts";
import { decodeHtmlEntities } from "./normalize.ts";
import { isoDay, oneLine, type FeedTerms, type LeadFeed, type LeadSignal } from "./leads-feed-types.ts";

/**
 * Indian startup funding news (T38). Reads a site's RSS feed and keeps headlines that announce a round
 * ("Zepto raises $450 Mn in Series G"). The headline, its date and its link are the signal; the article is
 * never fetched or copied. A headline carries no company domain, so the signal attaches only to a company
 * Doorstep already knows by that exact name (database function ingest_company_leads).
 *
 * Terms read on 2026-12-24: both sites below forbid automated access or commercial use without written
 * consent, so `allowedOn` is null and the feed does not run for them. When a site grants permission, record
 * it in Memory.md section 4, set `allowedOn` and `feedUrl`, and list the site in LEAD_NEWS_SITES.
 */

export interface NewsSite {
  id: string;
  name: string;
  /** Null until confirmed with the site. */
  feedUrl: string | null;
  terms: FeedTerms;
}

export const NEWS_SITES: readonly NewsSite[] = [
  {
    id: "inc42",
    name: "Inc42",
    feedUrl: null,
    terms: {
      url: "https://inc42.com/terms-and-conditions/",
      readOn: "2026-12-24",
      summary:
        "Personal, non-commercial use only; no scraper, robot, bot, spider or automated means to access, copy or monitor any content without Inc42's prior express written consent.",
      allowedOn: null,
    },
  },
  {
    id: "entrackr",
    name: "Entrackr",
    feedUrl: null,
    terms: {
      url: "https://entrackr.com/page/terms-of-use",
      readOn: "2026-12-24",
      summary:
        "Personal use only; forbids commercial use of any part of the site and any data gathering or extraction tools without Entrackr's express consent.",
      allowedOn: null,
    },
  },
];

export interface RssItem {
  title: string;
  link: string;
  pubDate: string;
}

function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  if (!m) return "";
  const inner = m[1]!.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1");
  return decodeHtmlEntities(inner.replace(/<[^>]+>/g, " ")).trim();
}

/** Items of an RSS 2.0 feed: title, link and date only. */
export function parseRssItems(xml: string, max = LEADS.newsMaxItems): RssItem[] {
  const items: RssItem[] = [];
  for (const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const block = m[1]!;
    items.push({ title: tag(block, "title"), link: tag(block, "link"), pubDate: tag(block, "pubDate") });
    if (items.length >= max) break;
  }
  return items;
}

const FUNDING = new RegExp(
  "^(?:exclusive:\\s*)?" +
    // An optional descriptor: "Fintech startup", "EV maker", "Healthtech platform".
    "(?:[a-z][\\w-]*(?:\\s+[a-z][\\w-]*){0,2}\\s+(?:startup|platform|company|unicorn|firm|maker)\\s+)?" +
    "([A-Za-z0-9][\\w.&'-]*(?:\\s+[A-Za-z0-9][\\w.&'-]*){0,3}?)" +
    "\\s+(?:raises|raised|secures|secured|bags|bagged|lands|nets|closes|picks up)\\s+(.{2,120})$",
  "i",
);

/** Reads "<Company> raises <round>" from a headline. Null when the headline is not a funding round. */
export function parseFundingHeadline(title: string): { company: string; round: string } | null {
  const m = title.replace(/\s+/g, " ").trim().match(FUNDING);
  if (!m) return null;
  const company = m[1]!.trim();
  const round = m[2]!.trim();
  if (
    company.length < 2 ||
    !/(\$|₹|rs\.?|inr|usd|mn|million|cr|crore|bn|billion|seed|series|round|funding)/i.test(round)
  ) {
    return null;
  }
  return { company, round };
}

export function newsSignals(site: NewsSite, items: RssItem[]): LeadSignal[] {
  const out: LeadSignal[] = [];
  for (const item of items) {
    const funding = parseFundingHeadline(item.title);
    const sourceUrl = httpsUrl(item.link);
    const date = isoDay(item.pubDate);
    if (!funding || !sourceUrl || !date) continue;
    out.push({
      companyName: funding.company.slice(0, 200),
      kind: "funding",
      date,
      summary: oneLine(`Raised ${funding.round} (${site.name})`),
      sourceUrl,
      source: `news:${site.id}`,
    });
  }
  return out;
}

export function createNewsLeadFeed(opts: { http: SourceHttpOptions; site: NewsSite }): LeadFeed {
  const { site } = opts;
  return {
    id: `news:${site.id}`,
    terms: site.terms,
    async fetch() {
      if (!site.feedUrl) return { signals: [], errors: ["no_feed_url"] };
      try {
        const xml = await getText(`news:${site.id}`, site.feedUrl, opts.http);
        return { signals: newsSignals(site, parseRssItems(xml)), errors: [] };
      } catch (error) {
        return { signals: [], errors: [failureReason(error)] };
      }
    },
  };
}
