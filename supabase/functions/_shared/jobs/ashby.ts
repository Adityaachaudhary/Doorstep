// GENERATED from src/lib/jobs-sources/ashby.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES } from "./constants.ts";
import type { JobBoard } from "./job-boards.ts";
import type { JobType, WorkMode } from "./domain.ts";
import { crawlOneBoard, kept, toDate } from "./board-crawl.ts";
import { getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import {
  cleanDescription,
  countryCode,
  decodeHtmlEntities,
  htmlToText,
  inferExperienceLevel,
  inferJobType,
  inferWorkMode,
} from "./normalize.ts";
import type { JobSource, NormalizedJob } from "./types.ts";

/**
 * Ashby public Job Posting API (task T34): GET https://api.ashbyhq.com/posting-api/job-board/{board}.
 * No key; read-only; published by Ashby so a company's postings can be shown on other sites. Unlisted
 * postings (`isListed: false`) are skipped. One board per crawl call.
 */

const postalSchema = z
  .object({ postalAddress: z.object({ addressCountry: z.string().nullish() }).nullish() })
  .nullish();

const jobSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  location: z.string().nullish(),
  secondaryLocations: z.array(z.object({ location: z.string().nullish() })).nullish(),
  employmentType: z.string().nullish(),
  workplaceType: z.string().nullish(),
  isRemote: z.boolean().nullish(),
  isListed: z.boolean().nullish(),
  publishedAt: z.string().nullish(),
  jobUrl: z.string(),
  applyUrl: z.string().nullish(),
  descriptionPlain: z.string().nullish(),
  descriptionHtml: z.string().nullish(),
  address: postalSchema,
});

const responseSchema = z.object({ jobs: z.array(z.unknown()) });

const WORKPLACE: Record<string, WorkMode> = { remote: "remote", hybrid: "hybrid", onsite: "onsite" };
const EMPLOYMENT: Record<string, JobType> = {
  fulltime: "full_time",
  parttime: "part_time",
  intern: "internship",
  contract: "contract",
  temporary: "contract",
};

export function normalizeAshbyJob(raw: unknown, board: JobBoard): NormalizedJob | null {
  const parsed = jobSchema.safeParse(raw);
  if (!parsed.success || parsed.data.isListed === false) return null;
  const job = parsed.data;
  // The job page, not the form: the user reads the posting before applying on the employer's site.
  const applyUrl = httpsUrl(job.jobUrl) ?? httpsUrl(job.applyUrl);
  if (!applyUrl) return null;

  const title = job.title.trim();
  const others = (job.secondaryLocations ?? []).map((l) => l.location?.trim()).filter(Boolean);
  const location = [job.location?.trim(), ...others].filter(Boolean).join("; ") || undefined;
  const description = cleanDescription(
    job.descriptionPlain ? decodeHtmlEntities(job.descriptionPlain) : htmlToText(job.descriptionHtml ?? ""),
    JOB_SOURCES.maxDescriptionChars,
  );
  return {
    source: "ashby",
    sourceKind: "ats_public",
    sourceJobId: job.id,
    title,
    companyName: board.company,
    companyDomain: board.domain,
    location,
    country: countryCode(job.address?.postalAddress?.addressCountry),
    workMode:
      WORKPLACE[job.workplaceType?.toLowerCase() ?? ""] ??
      (job.isRemote ? "remote" : inferWorkMode(`${title} ${location ?? ""}`)),
    jobType: EMPLOYMENT[job.employmentType?.toLowerCase() ?? ""] ?? inferJobType(title),
    experienceLevel: inferExperienceLevel(title, description),
    description,
    applyUrl,
    postedAt: toDate(job.publishedAt),
    raw: { board: board.token, id: job.id },
  };
}

export function createAshbySource(opts: { boards: JobBoard[]; http: SourceHttpOptions }): JobSource {
  return {
    id: "ashby",
    kind: "ats_public",
    crawl: ({ cursor }) =>
      crawlOneBoard("ashby", opts.boards, cursor, async (board) => {
        const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board.token)}`;
        const body = responseSchema.parse(await getJson("ashby", url, opts.http));
        return kept(body.jobs.map((raw) => normalizeAshbyJob(raw, board)));
      }),
  };
}
