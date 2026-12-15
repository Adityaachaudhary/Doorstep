// GENERATED from src/lib/jobs-sources/hackernews.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES } from "./constants.ts";
import { toDate } from "./board-crawl.ts";
import { failureReason, getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import {
  cleanDescription,
  decodeHtmlEntities,
  domainOf,
  htmlToText,
  inferExperienceLevel,
  inferJobType,
  inferWorkMode,
} from "./normalize.ts";
import type { JobPage, JobSource, NormalizedJob } from "./types.ts";

/**
 * Hacker News "Ask HN: Who is hiring?" (task T34), through the public HN Search API by Algolia
 * (hn.algolia.com/api; no key, no login). The `whoishiring` account posts a thread on the first weekday of
 * each month; every top-level comment is one company's post, usually "Company | Role | Location | ...".
 * Startups worldwide post there, often with a founder as the author. Posts that do not follow the header
 * format are skipped rather than guessed. The Apply link is the comment on news.ycombinator.com, where the
 * post says how to apply. The cursor is "storyId:page".
 */

const API = "https://hn.algolia.com/api/v1";
const ROLE =
  /\b(engineer|developer|programmer|designer|manager|scientist|analyst|architect|lead|head|founding|intern|sre|devops|researcher|marketer|recruiter|writer|consultant|specialist|director|vp|cto|product|data|ml|ai|frontend|backend|full[- ]?stack|mobile|ios|android|qa|sales|support|operations)\b/i;
const PLACE = /\b(remote|onsite|on-site|hybrid|in[- ]office|relocation)\b/i;
const NOT_PLACE = /\b(full[- ]time|part[- ]time|contract|intern|salary|equity|visa|\$|€|£|₹)/i;

const storiesSchema = z.object({
  hits: z.array(z.object({ objectID: z.string(), title: z.string().nullish() })),
});

const commentsSchema = z.object({
  nbPages: z.number().nullish(),
  hits: z.array(z.unknown()),
});

const commentSchema = z.object({
  objectID: z.string().min(1),
  parent_id: z.number().nullish(),
  story_id: z.number().nullish(),
  created_at: z.string().nullish(),
  comment_text: z.string().nullish(),
});

/** HN comments use bare <p> between paragraphs; turn them into line breaks before reading the text. */
export function hnText(html: string): string {
  return htmlToText(html.replace(/<p>/gi, "\n\n"));
}

export interface HnHeader {
  company: string;
  role: string;
  location?: string;
}

/** Reads "Company | Role | Location | ..." from a post's first line. Null when it is not a job header. */
export function parseHnHeader(firstLine: string): HnHeader | null {
  const parts = firstLine
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const [company, ...rest] = parts;
  if (!company || company.length > 80 || /^https?:/i.test(company)) return null;
  const role = rest.find((p) => ROLE.test(p) && !/^https?:/i.test(p) && !PLACE.test(p));
  if (!role) return null;
  const location =
    rest.find((p) => p !== role && PLACE.test(p) && !/^https?:/i.test(p)) ??
    rest.find((p) => p !== role && /,/.test(p) && !NOT_PLACE.test(p) && !/^https?:/i.test(p));
  return { company: company.replace(/\s*\((YC|yc)[^)]*\)\s*$/, "").trim() || company, role, location };
}

export function normalizeHnComment(raw: unknown, storyId: number): NormalizedJob | null {
  const parsed = commentSchema.safeParse(raw);
  if (!parsed.success) return null;
  const c = parsed.data;
  // Only top-level comments are job posts; replies are questions and answers.
  if (c.parent_id !== storyId || !c.comment_text) return null;
  const text = hnText(c.comment_text);
  const [firstLine = ""] = text.split("\n");
  const header = parseHnHeader(firstLine);
  if (!header) return null;
  const applyUrl = httpsUrl(`https://news.ycombinator.com/item?id=${encodeURIComponent(c.objectID)}`);
  if (!applyUrl) return null;

  // The company's site, when the post links one, lets the contact lookup find a founder (T36).
  const link = decodeHtmlEntities(c.comment_text).match(/https:\/\/[^\s"<>)]+/i)?.[0];
  const domain = domainOf(link);
  const title = header.role.slice(0, 200);
  const description = cleanDescription(text, JOB_SOURCES.maxDescriptionChars);
  return {
    source: "hackernews",
    sourceKind: "api",
    sourceJobId: c.objectID,
    title,
    companyName: header.company,
    companyDomain: domain && domain !== "news.ycombinator.com" ? domain : undefined,
    location: header.location,
    workMode: inferWorkMode(`${header.location ?? ""} ${firstLine}`),
    jobType: inferJobType(firstLine),
    experienceLevel: inferExperienceLevel(title, description),
    description,
    applyUrl,
    postedAt: toDate(c.created_at),
    raw: { board: `story:${storyId}`, id: c.objectID },
  };
}

export function createHackerNewsSource(opts: { http: SourceHttpOptions }): JobSource {
  return {
    id: "hackernews",
    kind: "api",
    async crawl({ cursor }): Promise<JobPage> {
      try {
        let storyId: number;
        let page = 0;
        if (cursor) {
          const [s, p] = cursor.split(":").map(Number);
          storyId = s!;
          page = p ?? 0;
        } else {
          const stories = storiesSchema.parse(
            await getJson(
              "hackernews",
              `${API}/search_by_date?tags=story,author_whoishiring&hitsPerPage=5`,
              opts.http,
            ),
          );
          const thread = stories.hits.find((h) => /who is hiring/i.test(h.title ?? ""));
          if (!thread) return { jobs: [], errors: 1, errorSummary: ["hackernews: no hiring thread"] };
          storyId = Number(thread.objectID);
        }
        if (!Number.isInteger(storyId) || !Number.isInteger(page)) return { jobs: [] };
        const url = `${API}/search_by_date?tags=comment,story_${storyId}&hitsPerPage=${JOB_SOURCES.hnHitsPerPage}&page=${page}`;
        const body = commentsSchema.parse(await getJson("hackernews", url, opts.http));
        const jobs = body.hits
          .map((raw) => normalizeHnComment(raw, storyId))
          .filter((j): j is NormalizedJob => j !== null);
        const more = page + 1 < (body.nbPages ?? 0);
        return {
          jobs,
          nextCursor: more ? `${storyId}:${page + 1}` : undefined,
          ...(more ? {} : { completedScope: `story:${storyId}` }),
        };
      } catch (error) {
        const reason = error instanceof z.ZodError ? "bad_shape" : failureReason(error);
        return { jobs: [], errors: 1, errorSummary: [`hackernews: ${reason}`] };
      }
    },
  };
}
