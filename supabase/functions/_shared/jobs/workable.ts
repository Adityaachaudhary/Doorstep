// GENERATED from src/lib/jobs-sources/workable.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES } from "./constants.ts";
import type { JobBoard } from "./job-boards.ts";
import { crawlOneBoard, kept, toDate } from "./board-crawl.ts";
import { getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import {
  cleanDescription,
  countryCode,
  htmlToText,
  inferExperienceLevel,
  inferJobType,
  inferWorkMode,
} from "./normalize.ts";
import type { JobSource, NormalizedJob } from "./types.ts";

/**
 * Workable public jobs widget (task T34): GET https://apply.workable.com/api/v1/widget/accounts/{account}
 * with `details=true` for descriptions. No key; read-only; the endpoint Workable publishes so companies
 * can embed their openings on other sites. One board per crawl call.
 */

const jobSchema = z.object({
  shortcode: z.string().min(1),
  title: z.string().min(1),
  url: z.string(),
  employment_type: z.string().nullish(),
  telecommuting: z.boolean().nullish(),
  published_on: z.string().nullish(),
  created_at: z.string().nullish(),
  city: z.string().nullish(),
  state: z.string().nullish(),
  country: z.string().nullish(),
  description: z.string().nullish(),
  locations: z
    .array(
      z.object({
        city: z.string().nullish(),
        region: z.string().nullish(),
        country: z.string().nullish(),
        countryCode: z.string().nullish(),
      }),
    )
    .nullish(),
});

const responseSchema = z.object({ name: z.string().nullish(), jobs: z.array(z.unknown()) });

export function normalizeWorkableJob(raw: unknown, board: JobBoard, company?: string): NormalizedJob | null {
  const parsed = jobSchema.safeParse(raw);
  if (!parsed.success) return null;
  const job = parsed.data;
  const applyUrl = httpsUrl(job.url);
  if (!applyUrl) return null;

  const title = job.title.trim();
  const places = (job.locations ?? []).map((l) => [l.city, l.region, l.country].filter(Boolean).join(", "));
  const location =
    places.filter(Boolean).join("; ") ||
    [job.city, job.state, job.country].filter(Boolean).join(", ") ||
    undefined;
  const description = cleanDescription(htmlToText(job.description ?? ""), JOB_SOURCES.maxDescriptionChars);
  return {
    source: "workable",
    sourceKind: "ats_public",
    sourceJobId: job.shortcode,
    title,
    companyName: company?.trim() || board.company,
    companyDomain: board.domain,
    location,
    country: countryCode(job.locations?.[0]?.countryCode) ?? countryCode(job.country),
    workMode: job.telecommuting ? "remote" : inferWorkMode(`${title} ${location ?? ""}`),
    jobType: inferJobType(job.employment_type ?? "") ?? inferJobType(title),
    experienceLevel: inferExperienceLevel(title, description),
    description,
    applyUrl,
    postedAt: toDate(job.published_on) ?? toDate(job.created_at),
    raw: { board: board.token, id: job.shortcode },
  };
}

export function createWorkableSource(opts: { boards: JobBoard[]; http: SourceHttpOptions }): JobSource {
  return {
    id: "workable",
    kind: "ats_public",
    crawl: ({ cursor }) =>
      crawlOneBoard("workable", opts.boards, cursor, async (board) => {
        const url = `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(board.token)}?details=true`;
        const body = responseSchema.parse(await getJson("workable", url, opts.http));
        return kept(body.jobs.map((raw) => normalizeWorkableJob(raw, board, body.name ?? undefined)));
      }),
  };
}
