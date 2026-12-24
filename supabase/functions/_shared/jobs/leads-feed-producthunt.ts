// GENERATED from src/lib/leads/feeds/producthunt.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES, LEADS } from "./constants.ts";
import { isRetryableHttpError, withRetry, withTimeout } from "./retry.ts";
import { failureReason, httpsUrl, SourceHttpError, type SourceHttpOptions } from "./http.ts";
import { isoDay, oneLine, type FeedTerms, type LeadFeed, type LeadSignal } from "./leads-feed-types.ts";

/**
 * Product Hunt launches (T38), through Product Hunt's GraphQL API v2 with a developer token. A launch has a
 * product name and a Product Hunt link but no company domain (the website field is a Product Hunt redirect),
 * so the signal attaches only to a company Doorstep already knows by that exact name.
 *
 * Terms read on 2026-12-24 (api.producthunt.com/v2/docs): "The Product Hunt API must not be used for
 * commercial purposes" without contacting hello@producthunt.com. Doorstep is a paid product, so `allowedOn`
 * is null and the feed does not run until Product Hunt agrees in writing (record it in Memory.md section 4).
 */

const API = "https://api.producthunt.com/v2/api/graphql";

export const PRODUCT_HUNT_TERMS: FeedTerms = {
  url: "https://api.producthunt.com/v2/docs",
  readOn: "2026-12-24",
  summary:
    "API needs an OAuth or developer token; must not be used for commercial purposes without permission from hello@producthunt.com; attribution with a link back to Product Hunt is requested; fair-use rate limits.",
  allowedOn: null,
};

const QUERY = `query Launches($first: Int!) {
  posts(order: NEWEST, first: $first) {
    edges { node { name tagline url createdAt
      topics(first: 5) { edges { node { name } } }
      makers { name headline } } }
  }
}`;

const nodeSchema = z.object({
  name: z.string().min(1),
  tagline: z.string().nullish(),
  url: z.string().nullish(),
  createdAt: z.string().nullish(),
  topics: z.object({ edges: z.array(z.object({ node: z.object({ name: z.string() }) })) }).nullish(),
  makers: z.array(z.object({ name: z.string().nullish(), headline: z.string().nullish() })).nullish(),
});

const bodySchema = z.object({
  data: z.object({ posts: z.object({ edges: z.array(z.object({ node: z.unknown() })) }) }),
});

export function parseProductHuntLaunches(body: unknown): LeadSignal[] {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return [];
  const out: LeadSignal[] = [];
  for (const edge of parsed.data.data.posts.edges) {
    const node = nodeSchema.safeParse(edge.node);
    if (!node.success) continue;
    const p = node.data;
    const sourceUrl = httpsUrl(p.url);
    const date = isoDay(p.createdAt);
    if (!sourceUrl || !date) continue;
    const founders = (p.makers ?? [])
      .map((m) => ({ name: (m.name ?? "").trim(), title: m.headline?.trim() || undefined }))
      .filter((m) => m.name && !/redacted/i.test(m.name) && m.name.length <= 120)
      .slice(0, 5);
    out.push({
      companyName: p.name.trim().slice(0, 200),
      kind: "launch",
      date,
      summary: oneLine(`Launched ${p.name.trim()} on Product Hunt${p.tagline ? `: ${p.tagline}` : ""}`),
      sourceUrl,
      source: "producthunt",
      description: p.tagline ?? undefined,
      tags: (p.topics?.edges ?? []).map((e) => e.node.name).slice(0, 12),
      founders: founders.length ? founders : undefined,
    });
  }
  return out;
}

export function createProductHuntLeadFeed(opts: { http: SourceHttpOptions; token: string }): LeadFeed {
  const doFetch = opts.http.fetchImpl ?? fetch;
  return {
    id: "producthunt",
    terms: PRODUCT_HUNT_TERMS,
    async fetch() {
      try {
        const body = await withRetry(
          () =>
            withTimeout(opts.http.timeoutMs ?? JOB_SOURCES.timeoutMs, async (signal) => {
              const response = await doFetch(API, {
                method: "POST",
                headers: {
                  Accept: "application/json",
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${opts.token}`,
                  "User-Agent": opts.http.userAgent,
                },
                body: JSON.stringify({ query: QUERY, variables: { first: LEADS.productHuntPosts } }),
                signal,
              });
              if (!response.ok) {
                await response.text().catch(() => "");
                throw new SourceHttpError(response.status, "producthunt");
              }
              return (await response.json()) as unknown;
            }),
          {
            maxTries: opts.http.maxTries ?? JOB_SOURCES.maxTries,
            baseDelayMs: JOB_SOURCES.retryBaseDelayMs,
            isRetryable: isRetryableHttpError,
            wait: opts.http.wait,
          },
        );
        return { signals: parseProductHuntLaunches(body), errors: [] };
      } catch (error) {
        return { signals: [], errors: [failureReason(error)] };
      }
    },
  };
}
