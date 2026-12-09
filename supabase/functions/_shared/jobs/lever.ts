// GENERATED from src/lib/jobs-sources/lever.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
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
import type { WorkMode } from "./domain.ts";

/**
 * Lever public Postings API (task T12): GET https://api.lever.co/v0/postings/{site}?mode=json.
 * No key; read-only; published by Lever so companies can show their postings on other sites. One request
 * per crawl call. The cursor is "boardIndex:skip", so large boards are read in pages.
 */

const postingSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  hostedUrl: z.string(),
  createdAt: z.union([z.number(), z.string()]).nullish(),
  country: z.string().nullish(),
  workplaceType: z.string().nullish(),
  categories: z
    .object({
      location: z.string().nullish(),
      commitment: z.string().nullish(),
      allLocations: z.array(z.string()).nullish(),
    })
    .nullish(),
  descriptionPlain: z.string().nullish(),
  lists: z.array(z.object({ text: z.string().nullish(), content: z.string().nullish() })).nullish(),
  additionalPlain: z.string().nullish(),
});

const WORKPLACE: Record<string, WorkMode> = {
  remote: "remote",
  hybrid: "hybrid",
  onsite: "onsite",
  "on-site": "onsite",
};

function description(p: z.infer<typeof postingSchema>): string {
  // The "plain" fields sometimes still carry HTML entities ("Sales &amp; Marketing").
  const parts = [decodeHtmlEntities(p.descriptionPlain ?? "")];
  for (const list of p.lists ?? []) {
    const items = htmlToText(list.content ?? "");
    if (items) parts.push(`${list.text?.trim() ?? ""}\n${items}`.trim());
  }
  if (p.additionalPlain) parts.push(decodeHtmlEntities(p.additionalPlain));
  return cleanDescription(parts.filter(Boolean).join("\n\n"), JOB_SOURCES.maxDescriptionChars);
}

export function normalizeLeverPosting(raw: unknown, board: JobBoard): NormalizedJob | null {
  const parsed = postingSchema.safeParse(raw);
  if (!parsed.success) return null;
  const p = parsed.data;
  const applyUrl = httpsUrl(p.hostedUrl);
  if (!applyUrl) return null;

  const title = p.text.trim();
  const location = p.categories?.location?.trim() || p.categories?.allLocations?.join(", ") || undefined;
  const text = description(p);
  const country = p.country && /^[A-Za-z]{2}$/.test(p.country) ? p.country.toUpperCase() : undefined;
  return {
    source: "lever",
    sourceKind: "ats_public",
    sourceJobId: p.id,
    title,
    companyName: board.company,
    companyDomain: board.domain,
    location,
    country,
    workMode: WORKPLACE[p.workplaceType?.toLowerCase() ?? ""] ?? inferWorkMode(`${title} ${location ?? ""}`),
    jobType: inferJobType(p.categories?.commitment ?? "") ?? inferJobType(title),
    experienceLevel: inferExperienceLevel(title, text),
    description: text,
    applyUrl,
    postedAt: toDate(p.createdAt),
    raw: { board: board.token, id: p.id },
  };
}

function toDate(value: number | string | null | undefined): Date | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const date = new Date(typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function parseCursor(cursor: string | undefined): { index: number; skip: number } {
  const [index, skip] = (cursor ?? "0:0").split(":").map(Number);
  return { index: Number.isInteger(index) ? index! : 0, skip: Number.isInteger(skip) ? skip! : 0 };
}

export function createLeverSource(opts: { boards: JobBoard[]; http: SourceHttpOptions }): JobSource {
  const pageSize = JOB_SOURCES.leverPageSize;
  return {
    id: "lever",
    kind: "ats_public",
    async crawl({ cursor }): Promise<JobPage> {
      const { index, skip } = parseCursor(cursor);
      const board = opts.boards[index];
      if (!board) return { jobs: [] };
      const nextBoard = index + 1 < opts.boards.length ? `${index + 1}:0` : undefined;
      const host = board.region === "eu" ? "api.eu.lever.co" : "api.lever.co";
      const url = `https://${host}/v0/postings/${encodeURIComponent(board.token)}?mode=json&skip=${skip}&limit=${pageSize}`;
      try {
        const body = z.array(z.unknown()).parse(await getJson("lever", url, opts.http));
        const jobs = body
          .map((raw) => normalizeLeverPosting(raw, board))
          .filter((j): j is NormalizedJob => j !== null);
        // A full page means there may be more postings on this board.
        const more = body.length >= pageSize;
        const nextCursor = more ? `${index}:${skip + pageSize}` : nextBoard;
        return { jobs, nextCursor, ...(more ? {} : { completedScope: board.token }) };
      } catch (error) {
        const reason = error instanceof z.ZodError ? "bad_shape" : failureReason(error);
        return {
          jobs: [],
          nextCursor: nextBoard,
          errors: 1,
          errorSummary: [`board ${board.token}: ${reason}`],
        };
      }
    },
  };
}
