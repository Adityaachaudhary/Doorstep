// GENERATED from src/lib/jobs-sources/greenhouse.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES } from "./constants.ts";
import type { JobBoard } from "./job-boards.ts";
import { failureReason, getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import {
  cleanDescription,
  decodeHtmlEntities,
  htmlToText,
  inferExperienceLevel,
  inferJobType,
  inferWorkMode,
} from "./normalize.ts";
import type { JobPage, JobSource, NormalizedJob } from "./types.ts";

/**
 * Greenhouse public Job Board API (task T12): GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs.
 * No key; read-only; published by Greenhouse so companies' jobs can be shown on other sites. One board per
 * crawl call, so the caller controls pacing; the cursor is the index of the next board.
 */

const jobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  title: z.string().min(1),
  absolute_url: z.string(),
  updated_at: z.string().nullish(),
  first_published: z.string().nullish(),
  company_name: z.string().nullish(),
  location: z.object({ name: z.string().nullish() }).nullish(),
  /** HTML, itself HTML-escaped ("&lt;p&gt;"), when requested with content=true. */
  content: z.string().nullish(),
});

const responseSchema = z.object({ jobs: z.array(z.unknown()) });

function toDate(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function normalizeGreenhouseJob(raw: unknown, board: JobBoard): NormalizedJob | null {
  const parsed = jobSchema.safeParse(raw);
  if (!parsed.success) return null;
  const job = parsed.data;
  const applyUrl = httpsUrl(job.absolute_url);
  if (!applyUrl) return null;

  const location = job.location?.name?.trim() || undefined;
  const description = cleanDescription(
    htmlToText(decodeHtmlEntities(job.content ?? "")),
    JOB_SOURCES.maxDescriptionChars,
  );
  const title = job.title.trim();
  return {
    source: "greenhouse",
    sourceKind: "ats_public",
    sourceJobId: String(job.id),
    title,
    companyName: job.company_name?.trim() || board.company,
    companyDomain: board.domain,
    location,
    workMode: inferWorkMode(`${title} ${location ?? ""}`),
    jobType: inferJobType(title) ?? inferJobType(description.slice(0, 3000)),
    experienceLevel: inferExperienceLevel(title, description),
    description,
    applyUrl,
    postedAt: toDate(job.first_published) ?? toDate(job.updated_at),
    // Only identifiers: the posting itself stays on the employer's board (rules.md section 17).
    raw: { board: board.token, id: String(job.id), updatedAt: job.updated_at ?? null },
  };
}

export function createGreenhouseSource(opts: { boards: JobBoard[]; http: SourceHttpOptions }): JobSource {
  return {
    id: "greenhouse",
    kind: "ats_public",
    async crawl({ cursor }): Promise<JobPage> {
      const index = cursor ? Number(cursor) : 0;
      const board = opts.boards[index];
      if (!Number.isInteger(index) || !board) return { jobs: [] };
      const nextCursor = index + 1 < opts.boards.length ? String(index + 1) : undefined;
      const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board.token)}/jobs?content=true`;
      try {
        const body = responseSchema.parse(await getJson("greenhouse", url, opts.http));
        const jobs = body.jobs
          .map((raw) => normalizeGreenhouseJob(raw, board))
          .filter((j): j is NormalizedJob => j !== null);
        return { jobs, nextCursor, completedScope: board.token };
      } catch (error) {
        const reason = error instanceof z.ZodError ? "bad_shape" : failureReason(error);
        return { jobs: [], nextCursor, errors: 1, errorSummary: [`board ${board.token}: ${reason}`] };
      }
    },
  };
}
