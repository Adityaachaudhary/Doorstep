// GENERATED from src/lib/jobs-sources/himalayas.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES } from "./constants.ts";
import { toDate } from "./board-crawl.ts";
import { failureReason, getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import { cleanDescription, countryCode, htmlToText, inferExperienceLevel, inferJobType } from "./normalize.ts";
import type { JobPage, JobSource, NormalizedJob } from "./types.ts";
import type { ExperienceLevel } from "./domain.ts";

/**
 * Himalayas remote jobs API (task T34): GET https://himalayas.app/jobs/api, cursor-paginated, 20 jobs a page.
 * Free; no key needed at our volume (one request per sync call). Terms (himalayas.app/terms#api, read
 * 2026-12-15, recorded in docs/Memory.md): every Apply action must use the API's `applicationLink`, the
 * jobs must show a visible "Himalayas" credit linking to himalayas.app, and they must never be passed on to
 * other job boards, aggregators or search engines (so no JobPosting structured data, no public feed).
 * The data refreshes daily, so each sweep reads at most `himalayasMaxPages` pages of the newest jobs.
 * The cursor is "pagesRead|apiCursor".
 */

const jobSchema = z.object({
  guid: z.string().min(1),
  title: z.string().min(1),
  companyName: z.string().min(1),
  applicationLink: z.string(),
  description: z.string().nullish(),
  excerpt: z.string().nullish(),
  employmentType: z.string().nullish(),
  seniority: z.array(z.string()).nullish(),
  locationRestrictions: z.array(z.string()).nullish(),
  pubDate: z.number().nullish(),
});

const responseSchema = z.object({ jobs: z.array(z.unknown()), nextCursor: z.string().nullish() });

const SENIORITY: Record<string, ExperienceLevel> = {
  "entry-level": "entry",
  "mid-level": "mid",
  senior: "senior",
  manager: "senior",
  director: "senior",
  executive: "senior",
};

export function normalizeHimalayasJob(raw: unknown): NormalizedJob | null {
  const parsed = jobSchema.safeParse(raw);
  if (!parsed.success) return null;
  const job = parsed.data;
  // Terms: the Apply link must be Himalayas' applicationLink, never the employer's own link.
  const applyUrl = httpsUrl(job.applicationLink);
  if (!applyUrl) return null;

  const places = job.locationRestrictions ?? [];
  const title = job.title.trim();
  const description = cleanDescription(
    htmlToText(job.description || job.excerpt || ""),
    JOB_SOURCES.maxDescriptionChars,
  );
  const level = (job.seniority ?? []).map((s) => SENIORITY[s.toLowerCase()]).find(Boolean);
  return {
    source: "himalayas",
    sourceKind: "api",
    sourceJobId: job.guid,
    title,
    companyName: job.companyName.trim(),
    location: places.length ? `Remote (${places.join(", ")})` : "Remote (worldwide)",
    country: places.length === 1 ? countryCode(places[0]) : undefined,
    workMode: "remote",
    jobType: inferJobType(job.employmentType ?? "") ?? inferJobType(title),
    experienceLevel: level ?? inferExperienceLevel(title, description),
    description,
    applyUrl,
    postedAt: job.pubDate ? toDate(job.pubDate * 1000) : undefined,
    raw: { board: "feed", id: job.guid },
  };
}

export function createHimalayasSource(opts: { http: SourceHttpOptions }): JobSource {
  return {
    id: "himalayas",
    kind: "api",
    async crawl({ cursor }): Promise<JobPage> {
      const [readText, apiCursor] = (cursor ?? "0|").split("|");
      const read = Number(readText) || 0;
      if (read >= JOB_SOURCES.himalayasMaxPages) return { jobs: [] };
      const params = new URLSearchParams({ limit: "20" });
      if (apiCursor) params.set("cursor", apiCursor);
      try {
        const body = responseSchema.parse(
          await getJson("himalayas", `https://himalayas.app/jobs/api?${params}`, opts.http),
        );
        const jobs = body.jobs.map(normalizeHimalayasJob).filter((j): j is NormalizedJob => j !== null);
        const more = Boolean(body.nextCursor) && read + 1 < JOB_SOURCES.himalayasMaxPages;
        // Only the newest pages are read, so jobs are never retired by a sweep; the 30-day expiry does it.
        return { jobs, nextCursor: more ? `${read + 1}|${body.nextCursor}` : undefined };
      } catch (error) {
        const reason = error instanceof z.ZodError ? "bad_shape" : failureReason(error);
        return { jobs: [], errors: 1, errorSummary: [`himalayas page ${read + 1}: ${reason}`] };
      }
    },
  };
}
