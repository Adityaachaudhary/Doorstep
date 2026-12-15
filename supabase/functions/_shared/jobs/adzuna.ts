// GENERATED from src/lib/jobs-sources/adzuna.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES } from "./constants.ts";
import type { JobType } from "./domain.ts";
import { failureReason, getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import {
  cleanDescription,
  countryCode,
  htmlToText,
  inferExperienceLevel,
  inferJobType,
  inferWorkMode,
} from "./normalize.ts";
import type { JobPage, JobSearchQuery, JobSource, NormalizedJob } from "./types.ts";

/**
 * Adzuna job search API (task T12): GET https://api.adzuna.com/v1/api/jobs/{country}/search/{page}.
 * Needs ADZUNA_APP_ID and ADZUNA_APP_KEY; without them the registry leaves this source out. Adzuna's terms
 * (recorded in docs/Memory.md): free keys are for evaluation, a revenue-earning product needs their
 * licence, and every listing shown must carry an "Adzuna" link. The keys travel in the query string, so
 * the URL is never logged. Adzuna returns a snippet of the description, not the full text.
 *
 * Several country sites can be searched (T34, for job seekers looking in India and abroad): ADZUNA_COUNTRY
 * is a list such as "in,gb,us,ca,de". A query whose target locations name a country ("Berlin, Germany")
 * searches only that country's site; otherwise every listed site is searched. The cursor is
 * "countryIndex:page".
 */

const resultSchema = z.object({
  id: z.union([z.string(), z.number()]),
  title: z.string().min(1),
  description: z.string().nullish(),
  created: z.string().nullish(),
  redirect_url: z.string(),
  company: z.object({ display_name: z.string().nullish() }).nullish(),
  location: z.object({ display_name: z.string().nullish(), area: z.array(z.string()).nullish() }).nullish(),
  contract_time: z.string().nullish(),
  contract_type: z.string().nullish(),
});

const responseSchema = z.object({ count: z.number().nullish(), results: z.array(z.unknown()) });

function jobTypeOf(contractTime?: string | null, contractType?: string | null): JobType | undefined {
  if (contractType === "contract") return "contract";
  if (contractTime === "part_time") return "part_time";
  if (contractTime === "full_time") return "full_time";
  return undefined;
}

export function normalizeAdzunaResult(raw: unknown, country: string): NormalizedJob | null {
  const parsed = resultSchema.safeParse(raw);
  if (!parsed.success) return null;
  const r = parsed.data;
  const applyUrl = httpsUrl(r.redirect_url);
  const company = r.company?.display_name?.trim();
  if (!applyUrl || !company) return null;

  // Adzuna marks search terms in titles and snippets with <strong>.
  const title = htmlToText(r.title);
  const description = cleanDescription(htmlToText(r.description ?? ""), JOB_SOURCES.maxDescriptionChars);
  const location = r.location?.display_name?.trim() || undefined;
  const created = r.created ? new Date(r.created) : undefined;
  return {
    source: "adzuna",
    sourceKind: "api",
    sourceJobId: String(r.id),
    title,
    companyName: company,
    location,
    country: country.toUpperCase(),
    workMode: inferWorkMode(`${title} ${location ?? ""} ${description}`),
    jobType: jobTypeOf(r.contract_time, r.contract_type) ?? inferJobType(title),
    experienceLevel: inferExperienceLevel(title, description),
    description,
    applyUrl,
    postedAt: created && !Number.isNaN(created.getTime()) ? created : undefined,
    raw: { id: String(r.id) },
  };
}

/** Query parameters for one search page. "Remote" is a search word for Adzuna, not a place. */
export function adzunaParams(query: JobSearchQuery, appId: string, appKey: string): URLSearchParams {
  const remote = query.locations.some((l) => /^remote$/i.test(l.trim()));
  const place = query.locations.find((l) => !/^remote$/i.test(l.trim()));
  const what = [...query.keywords, ...(remote && !place ? ["remote"] : [])].join(" ").trim();
  const params = new URLSearchParams({
    app_id: appId,
    app_key: appKey,
    results_per_page: String(JOB_SOURCES.adzunaPageSize),
    "content-type": "application/json",
  });
  if (what) params.set("what", what);
  if (place) params.set("where", place);
  if (query.postedWithinDays) params.set("max_days_old", String(query.postedWithinDays));
  return params;
}

/** Adzuna country sites to search for a query: the ones its locations name, else all configured ones. */
export function adzunaCountries(query: JobSearchQuery, configured: string[]): string[] {
  const named = new Set(
    query.locations
      .map((l) => countryCode(l.split(",").pop()) ?? countryCode(l))
      .filter((c): c is string => Boolean(c))
      .map((c) => (c === "GB" ? "gb" : c.toLowerCase())),
  );
  const picked = configured.filter((c) => named.has(c));
  return picked.length ? picked : configured;
}

export function parseCountries(value: string): string[] {
  const list = value
    .split(",")
    .map((c) => c.trim().toLowerCase())
    .filter((c) => /^[a-z]{2}$/.test(c));
  return list.length ? [...new Set(list)] : ["in"];
}

export function createAdzunaSource(opts: {
  appId: string;
  appKey: string;
  /** Country sites, for example ["in", "gb", "us"]. */
  countries: string[];
  http: SourceHttpOptions;
}): JobSource {
  return {
    id: "adzuna",
    kind: "api",
    async search(query, cursor): Promise<JobPage> {
      const countries = adzunaCountries(query, opts.countries);
      const [ci, p] = (cursor ?? "0:1").split(":").map(Number);
      const countryIndex = Number.isInteger(ci) ? ci! : 0;
      const page = Number.isInteger(p) ? p! : 1;
      const country = countries[countryIndex];
      if (!country || page < 1 || page > JOB_SOURCES.adzunaMaxPages) return { jobs: [] };
      const nextCountry = countryIndex + 1 < countries.length ? `${countryIndex + 1}:1` : undefined;
      const params = adzunaParams(query, opts.appId, opts.appKey);
      const url = `https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(country)}/search/${page}?${params}`;
      try {
        const body = responseSchema.parse(await getJson("adzuna", url, opts.http));
        const jobs = body.results
          .map((raw) => normalizeAdzunaResult(raw, country))
          .filter((j): j is NormalizedJob => j !== null);
        const more =
          body.results.length >= JOB_SOURCES.adzunaPageSize &&
          page < JOB_SOURCES.adzunaMaxPages &&
          (body.count ?? 0) > page * JOB_SOURCES.adzunaPageSize;
        return { jobs, nextCursor: more ? `${countryIndex}:${page + 1}` : nextCountry };
      } catch (error) {
        const reason = error instanceof z.ZodError ? "bad_shape" : failureReason(error);
        return {
          jobs: [],
          nextCursor: nextCountry,
          errors: 1,
          errorSummary: [`search ${country} page ${page}: ${reason}`],
        };
      }
    },
  };
}
