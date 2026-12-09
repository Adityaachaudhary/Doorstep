// GENERATED from src/lib/jobs-sources/adzuna.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES } from "./constants.ts";
import type { JobType } from "./domain.ts";
import { failureReason, getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import { cleanDescription, htmlToText, inferExperienceLevel, inferJobType, inferWorkMode } from "./normalize.ts";
import type { JobPage, JobSearchQuery, JobSource, NormalizedJob } from "./types.ts";

/**
 * Adzuna job search API (task T12): GET https://api.adzuna.com/v1/api/jobs/{country}/search/{page}.
 * Needs ADZUNA_APP_ID and ADZUNA_APP_KEY; without them the registry leaves this source out. Adzuna's terms
 * (recorded in docs/Memory.md): free keys are for evaluation, a revenue-earning product needs their
 * licence, and every listing shown must carry an "Adzuna" link. The keys travel in the query string, so
 * the URL is never logged. Adzuna returns a snippet of the description, not the full text.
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

export function createAdzunaSource(opts: {
  appId: string;
  appKey: string;
  country: string;
  http: SourceHttpOptions;
}): JobSource {
  return {
    id: "adzuna",
    kind: "api",
    async search(query, cursor): Promise<JobPage> {
      const page = cursor ? Number(cursor) : 1;
      if (!Number.isInteger(page) || page < 1 || page > JOB_SOURCES.adzunaMaxPages) return { jobs: [] };
      const params = adzunaParams(query, opts.appId, opts.appKey);
      const url = `https://api.adzuna.com/v1/api/jobs/${encodeURIComponent(opts.country)}/search/${page}?${params}`;
      try {
        const body = responseSchema.parse(await getJson("adzuna", url, opts.http));
        const jobs = body.results
          .map((raw) => normalizeAdzunaResult(raw, opts.country))
          .filter((j): j is NormalizedJob => j !== null);
        const more =
          body.results.length >= JOB_SOURCES.adzunaPageSize &&
          page < JOB_SOURCES.adzunaMaxPages &&
          (body.count ?? 0) > page * JOB_SOURCES.adzunaPageSize;
        return { jobs, nextCursor: more ? String(page + 1) : undefined };
      } catch (error) {
        const reason = error instanceof z.ZodError ? "bad_shape" : failureReason(error);
        return { jobs: [], errors: 1, errorSummary: [`search page ${page}: ${reason}`] };
      }
    },
  };
}
