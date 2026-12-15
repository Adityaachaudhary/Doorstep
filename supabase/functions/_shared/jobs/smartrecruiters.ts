// GENERATED from src/lib/jobs-sources/smartrecruiters.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES } from "./constants.ts";
import type { JobBoard } from "./job-boards.ts";
import { kept, toDate } from "./board-crawl.ts";
import { failureReason, getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import {
  cleanDescription,
  countryCode,
  htmlToText,
  inferExperienceLevel,
  inferJobType,
  inferWorkMode,
} from "./normalize.ts";
import type { JobPage, JobSource, NormalizedJob } from "./types.ts";
import type { ExperienceLevel } from "./domain.ts";

/**
 * SmartRecruiters public Posting API (task T34): GET https://api.smartrecruiters.com/v1/companies/{id}/postings
 * lists a company's published postings, and /postings/{postingId} gives one posting's text. No key;
 * read-only; published so companies' openings can be shown elsewhere. The cursor is "boardIndex:offset".
 * Big employers list thousands of postings, so only the newest `smartRecruitersMaxPages` pages are read.
 */

const postingSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  releasedDate: z.string().nullish(),
  company: z.object({ identifier: z.string().nullish(), name: z.string().nullish() }).nullish(),
  location: z
    .object({
      city: z.string().nullish(),
      country: z.string().nullish(),
      remote: z.boolean().nullish(),
      hybrid: z.boolean().nullish(),
      fullLocation: z.string().nullish(),
    })
    .nullish(),
  typeOfEmployment: z.object({ label: z.string().nullish() }).nullish(),
  experienceLevel: z.object({ id: z.string().nullish() }).nullish(),
});

const listSchema = z.object({ totalFound: z.number().nullish(), content: z.array(z.unknown()) });

const detailSchema = z.object({
  postingUrl: z.string().nullish(),
  jobAd: z
    .object({
      sections: z.record(
        z.string(),
        z.object({ title: z.string().nullish(), text: z.string().nullish() }).nullish(),
      ),
    })
    .nullish(),
});

const LEVELS: Record<string, ExperienceLevel> = {
  internship: "student",
  entry_level: "entry",
  associate: "mid",
  mid_senior_level: "senior",
  director: "senior",
  executive: "senior",
};

/** The posting text: job description and qualifications first, the company blurb last. */
export function smartRecruitersText(detail: unknown): { text: string; postingUrl?: string } {
  const parsed = detailSchema.safeParse(detail);
  if (!parsed.success) return { text: "" };
  const sections = parsed.data.jobAd?.sections ?? {};
  const order = ["jobDescription", "qualifications", "additionalInformation", "companyDescription"];
  const parts = order
    .map((key) => sections[key])
    .filter((s) => s?.text)
    .map((s) => `${s?.title ?? ""}\n${htmlToText(s?.text ?? "")}`.trim());
  return { text: parts.join("\n\n"), postingUrl: parsed.data.postingUrl ?? undefined };
}

export function normalizeSmartRecruitersPosting(
  raw: unknown,
  board: JobBoard,
  detail?: { text: string; postingUrl?: string },
): NormalizedJob | null {
  const parsed = postingSchema.safeParse(raw);
  if (!parsed.success) return null;
  const p = parsed.data;
  const companyId = p.company?.identifier || board.token;
  const applyUrl =
    httpsUrl(detail?.postingUrl) ??
    httpsUrl(`https://jobs.smartrecruiters.com/${encodeURIComponent(companyId)}/${encodeURIComponent(p.id)}`);
  if (!applyUrl) return null;

  const title = p.name.trim();
  const location = p.location?.fullLocation?.trim() || p.location?.city?.trim() || undefined;
  const description = cleanDescription(detail?.text ?? "", JOB_SOURCES.maxDescriptionChars);
  return {
    source: "smartrecruiters",
    sourceKind: "ats_public",
    sourceJobId: p.id,
    title,
    companyName: p.company?.name?.trim() || board.company,
    companyDomain: board.domain,
    location,
    country: countryCode(p.location?.country),
    workMode: p.location?.remote
      ? "remote"
      : p.location?.hybrid
        ? "hybrid"
        : (inferWorkMode(`${title} ${location ?? ""}`) ?? "onsite"),
    jobType: inferJobType(p.typeOfEmployment?.label ?? "") ?? inferJobType(title),
    experienceLevel: inferExperienceLevel(title, description) ?? LEVELS[p.experienceLevel?.id ?? ""],
    description,
    applyUrl,
    postedAt: toDate(p.releasedDate),
    raw: { board: board.token, id: p.id },
  };
}

function parseCursor(cursor: string | undefined): { index: number; offset: number } {
  const [index, offset] = (cursor ?? "0:0").split(":").map(Number);
  return { index: Number.isInteger(index) ? index! : 0, offset: Number.isInteger(offset) ? offset! : 0 };
}

export function createSmartRecruitersSource(opts: {
  boards: JobBoard[];
  http: SourceHttpOptions;
}): JobSource {
  const pageSize = JOB_SOURCES.smartRecruitersPageSize;
  const maxOffset = pageSize * JOB_SOURCES.smartRecruitersMaxPages;
  return {
    id: "smartrecruiters",
    kind: "ats_public",
    async crawl({ cursor }): Promise<JobPage> {
      const { index, offset } = parseCursor(cursor);
      const board = opts.boards[index];
      if (!board) return { jobs: [] };
      const nextBoard = index + 1 < opts.boards.length ? `${index + 1}:0` : undefined;
      const base = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(board.token)}/postings`;
      try {
        const list = listSchema.parse(
          await getJson("smartrecruiters", `${base}?limit=${pageSize}&offset=${offset}`, opts.http),
        );
        const jobs: Array<NormalizedJob | null> = [];
        let detailErrors = 0;
        for (const raw of list.content) {
          const id = postingSchema.safeParse(raw).data?.id;
          let detail: { text: string; postingUrl?: string } | undefined;
          if (id) {
            try {
              detail = smartRecruitersText(
                await getJson("smartrecruiters", `${base}/${encodeURIComponent(id)}`, opts.http),
              );
            } catch {
              // The posting is kept with its title only; the next sweep tries the text again.
              detailErrors += 1;
            }
          }
          jobs.push(normalizeSmartRecruitersPosting(raw, board, detail));
        }
        const total = list.totalFound ?? 0;
        const more = list.content.length >= pageSize && offset + pageSize < Math.min(total, maxOffset);
        const lastPage = !more && offset + pageSize >= total;
        return {
          jobs: kept(jobs),
          nextCursor: more ? `${index}:${offset + pageSize}` : nextBoard,
          // Retire missing jobs only when the whole board was read, never after the page cap.
          ...(lastPage ? { completedScope: board.token } : {}),
          ...(detailErrors
            ? {
                errors: detailErrors,
                errorSummary: [`smartrecruiters board ${board.token}: ${detailErrors} details failed`],
              }
            : {}),
        };
      } catch (error) {
        const reason = error instanceof z.ZodError ? "bad_shape" : failureReason(error);
        return {
          jobs: [],
          nextCursor: nextBoard,
          errors: 1,
          errorSummary: [`smartrecruiters board ${board.token}: ${reason}`],
        };
      }
    },
  };
}
