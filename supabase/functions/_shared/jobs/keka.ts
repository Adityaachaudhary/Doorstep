// GENERATED from src/lib/jobs-sources/keka.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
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
 * Keka careers portals (task T34), used by many Indian companies:
 * GET https://{tenant}.keka.com/careers/api/embedjobs/default/active/{portal}. This is the JSON the
 * company's own careers page and its embeddable widget read. Keka's robots.txt disallows `/` and allows
 * `/careers/`, and this adapter reads nothing outside `/careers/`. No key, no login. One board per call.
 */

const TENANT = /^[a-z0-9][a-z0-9-]{0,62}$/;
const PORTAL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const jobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  title: z.string().min(1),
  description: z.string().nullish(),
  departmentName: z.string().nullish(),
  experience: z.string().nullish(),
  publishedOn: z.string().nullish(),
  jobLocations: z
    .array(
      z.object({
        name: z.string().nullish(),
        city: z.string().nullish(),
        countryCode: z.string().nullish(),
        countryName: z.string().nullish(),
      }),
    )
    .nullish(),
});

export function normalizeKekaJob(raw: unknown, board: JobBoard): NormalizedJob | null {
  const parsed = jobSchema.safeParse(raw);
  if (!parsed.success || !TENANT.test(board.token)) return null;
  const job = parsed.data;
  const id = String(job.id);
  if (!/^\d+$/.test(id)) return null;
  const applyUrl = httpsUrl(`https://${board.token}.keka.com/careers/jobdetails/${id}`);
  if (!applyUrl) return null;

  const title = job.title.trim();
  const places = (job.jobLocations ?? []).map((l) => (l.city ?? l.name ?? "").trim()).filter(Boolean);
  const country = (job.jobLocations ?? []).map((l) => l.countryName ?? "").find(Boolean);
  const location = places.length ? `${places.join(", ")}${country ? `, ${country}` : ""}` : undefined;
  const text = htmlToText(job.description ?? "");
  // Keka gives experience as "4-7" (years); the level is read from that when the title says nothing.
  const years = job.experience ? `${job.experience} years` : "";
  const description = cleanDescription(text, JOB_SOURCES.maxDescriptionChars);
  return {
    source: "keka",
    sourceKind: "ats_public",
    sourceJobId: `${board.token}:${id}`,
    title,
    companyName: board.company,
    companyDomain: board.domain,
    location,
    country: countryCode(job.jobLocations?.[0]?.countryCode),
    workMode: inferWorkMode(`${title} ${location ?? ""} ${text.slice(0, 300)}`),
    jobType: inferJobType(title) ?? inferJobType(text.slice(0, 3000)),
    experienceLevel: inferExperienceLevel(title, `${years} ${description}`),
    description,
    applyUrl,
    postedAt: toDate(job.publishedOn),
    raw: { board: board.token, id },
  };
}

export function createKekaSource(opts: { boards: JobBoard[]; http: SourceHttpOptions }): JobSource {
  return {
    id: "keka",
    kind: "ats_public",
    crawl: ({ cursor }) =>
      crawlOneBoard("keka", opts.boards, cursor, async (board) => {
        if (!TENANT.test(board.token) || !board.portal || !PORTAL.test(board.portal)) {
          throw new z.ZodError([]);
        }
        const url = `https://${board.token}.keka.com/careers/api/embedjobs/default/active/${board.portal}`;
        const body = z.array(z.unknown()).parse(await getJson("keka", url, opts.http));
        return kept(body.map((raw) => normalizeKekaJob(raw, board)));
      }),
  };
}
