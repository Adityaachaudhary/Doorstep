// GENERATED from src/lib/leads/feeds/hn.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES, LEADS } from "./constants.ts";
import { hnText, parseHnHeader } from "./hackernews.ts";
import { failureReason, getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import { decodeHtmlEntities, domainOf } from "./normalize.ts";
import { isoDay, oneLine, type FeedTerms, type LeadFeed, type LeadSignal } from "./leads-feed-types.ts";

/**
 * Hacker News "Who is hiring?" posts written by a founder (T38), through the same public HN Search API by
 * Algolia as the job source (T34, D-060). Only top-level posts in the newest thread whose author says they
 * are a founder, CEO or CTO ("I'm the founder", "we're the co-founders", a sign-off "- Ana, CTO"), and that
 * link the company's own site, become signals. The date is the post's date; the link is the post on
 * news.ycombinator.com. HN usernames are not names, so no founder names are stored.
 */

const API = "https://hn.algolia.com/api/v1";

export const HN_TERMS: FeedTerms = {
  url: "https://hn.algolia.com/api",
  readOn: "2026-12-24",
  summary:
    "HN Search API by Algolia: public, no key, already used for HN jobs (D-060). Link each signal to the post on news.ycombinator.com.",
  allowedOn: "2026-12-15",
};

const FOUNDER_SAYS = /\b(?:i'?m|i am|we'?re|we are)\b[^.\n]{0,40}?\b(?:co-?founders?|founders?|ceo|cto)\b/i;
const FOUNDER_SIGNS = /^\s*[-–—]\s*[^\n]{1,40}?\b(?:co-?founder|founder|ceo|cto)\b/im;

/** True when the post's author says they founded or run the company. */
export function writtenByFounder(text: string): boolean {
  return FOUNDER_SAYS.test(text) || FOUNDER_SIGNS.test(text);
}

const storiesSchema = z.object({
  hits: z.array(z.object({ objectID: z.string(), title: z.string().nullish() })),
});

const commentsSchema = z.object({ nbPages: z.number().nullish(), hits: z.array(z.unknown()) });

const commentSchema = z.object({
  objectID: z.string().min(1),
  parent_id: z.number().nullish(),
  created_at: z.string().nullish(),
  comment_text: z.string().nullish(),
});

export function parseHnLead(raw: unknown, storyId: number): LeadSignal | null {
  const parsed = commentSchema.safeParse(raw);
  if (!parsed.success) return null;
  const c = parsed.data;
  if (c.parent_id !== storyId || !c.comment_text) return null;
  const text = hnText(c.comment_text);
  if (!writtenByFounder(text)) return null;
  const header = parseHnHeader(text.split("\n")[0] ?? "");
  if (!header) return null;
  const link = decodeHtmlEntities(c.comment_text).match(/https:\/\/[^\s"<>)]+/i)?.[0];
  const domain = domainOf(link);
  const sourceUrl = httpsUrl(`https://news.ycombinator.com/item?id=${encodeURIComponent(c.objectID)}`);
  const date = isoDay(c.created_at);
  if (!domain || domain.endsWith("ycombinator.com") || !sourceUrl || !date) return null;
  return {
    companyName: header.company.slice(0, 200),
    domain,
    kind: "hiring_post",
    date,
    summary: oneLine(`A founder posted on Hacker News "Who is hiring?": ${header.role}`),
    sourceUrl,
    source: "hn",
    description: text.slice(0, 4000),
    location: header.location ? oneLine(header.location, 120) : undefined,
  };
}

export function createHnLeadFeed(opts: { http: SourceHttpOptions; maxPages?: number }): LeadFeed {
  return {
    id: "hn",
    terms: HN_TERMS,
    async fetch() {
      const signals: LeadSignal[] = [];
      const errors: string[] = [];
      try {
        const stories = storiesSchema.parse(
          await getJson("hn", `${API}/search_by_date?tags=story,author_whoishiring&hitsPerPage=5`, opts.http),
        );
        const thread = stories.hits.find((h) => /who is hiring/i.test(h.title ?? ""));
        const storyId = Number(thread?.objectID);
        if (!thread || !Number.isInteger(storyId)) return { signals, errors: ["no_thread"] };
        const maxPages = opts.maxPages ?? LEADS.hnMaxPages;
        for (let page = 0; page < maxPages; page++) {
          const url = `${API}/search_by_date?tags=comment,story_${storyId}&hitsPerPage=${JOB_SOURCES.hnHitsPerPage}&page=${page}`;
          const body = commentsSchema.parse(await getJson("hn", url, opts.http));
          for (const raw of body.hits) {
            const signal = parseHnLead(raw, storyId);
            if (signal) signals.push(signal);
          }
          if (page + 1 >= (body.nbPages ?? 1)) break;
        }
      } catch (error) {
        errors.push(failureReason(error));
      }
      return { signals, errors };
    },
  };
}
