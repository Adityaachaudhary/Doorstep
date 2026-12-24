// GENERATED from src/lib/leads/feeds/yc.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { YC_HIRING_URL } from "./companies-discovery.ts";
import { failureReason, getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import { domainOf } from "./normalize.ts";
import { isoDay, oneLine, type FeedTerms, type LeadFeed, type LeadSignal } from "./leads-feed-types.ts";

/**
 * YC directory (T38). The same public daily copy of YC's directory that the company registry imports (T35,
 * D-061): YC companies marked as hiring, with their batch and the date YC's directory lists them as launched.
 * That date is the signal date, so only companies listed in the last 60 days become leads (recent batches).
 * The source link is the company's page on ycombinator.com.
 */

export const YC_TERMS: FeedTerms = {
  url: "https://github.com/yc-oss/api",
  readOn: "2026-12-24",
  summary:
    "yc-oss publishes a daily JSON copy of YC's public company directory on GitHub Pages, free, no key. Already used for the company registry (D-061). Link each lead to the company's ycombinator.com page.",
  allowedOn: "2026-12-15",
};

const founderSchema = z.object({
  full_name: z.string().nullish(),
  name: z.string().nullish(),
  title: z.string().nullish(),
});

const companySchema = z.object({
  name: z.string().min(1),
  website: z.string().nullish(),
  url: z.string().nullish(),
  one_liner: z.string().nullish(),
  long_description: z.string().nullish(),
  all_locations: z.string().nullish(),
  tags: z.array(z.string()).nullish(),
  industries: z.array(z.string()).nullish(),
  batch: z.string().nullish(),
  launched_at: z.number().nullish(),
  isHiring: z.boolean().nullish(),
  status: z.string().nullish(),
  founders: z.array(founderSchema).nullish(),
});

export function parseYcLeads(body: unknown): LeadSignal[] {
  const list = z.array(z.unknown()).safeParse(body);
  if (!list.success) return [];
  const out: LeadSignal[] = [];
  for (const raw of list.data) {
    const parsed = companySchema.safeParse(raw);
    if (!parsed.success) continue;
    const c = parsed.data;
    if (c.isHiring === false || (c.status && !/^(active|public)$/i.test(c.status))) continue;
    const domain = domainOf(c.website);
    const sourceUrl = httpsUrl(c.url);
    const date = c.launched_at ? isoDay(c.launched_at * 1000) : null;
    const batch = c.batch?.trim();
    if (!domain || !sourceUrl || !date || !batch) continue;
    const founders = (c.founders ?? [])
      .map((f) => ({ name: (f.full_name ?? f.name ?? "").trim(), title: f.title?.trim() || undefined }))
      .filter((f) => f.name.length > 0 && f.name.length <= 120)
      .slice(0, 5);
    out.push({
      companyName: c.name.trim().slice(0, 200),
      domain,
      kind: "yc_batch",
      date,
      summary: oneLine(`In Y Combinator's ${batch} batch and hiring`),
      sourceUrl,
      source: "yc",
      description: [c.one_liner, c.long_description].filter(Boolean).join("\n\n").slice(0, 4000) || undefined,
      location: c.all_locations ? oneLine(c.all_locations, 120) : undefined,
      tags: [...new Set([...(c.industries ?? []), ...(c.tags ?? [])])].slice(0, 12),
      founders: founders.length ? founders : undefined,
    });
  }
  return out;
}

export function createYcLeadFeed(opts: { http: SourceHttpOptions }): LeadFeed {
  return {
    id: "yc",
    terms: YC_TERMS,
    async fetch() {
      try {
        return { signals: parseYcLeads(await getJson("yc", YC_HIRING_URL, opts.http)), errors: [] };
      } catch (error) {
        return { signals: [], errors: [failureReason(error)] };
      }
    },
  };
}
