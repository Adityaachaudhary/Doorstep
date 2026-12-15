// GENERATED from src/lib/jobs-sources/remoteok.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { JOB_SOURCES } from "./constants.ts";
import { toDate } from "./board-crawl.ts";
import { failureReason, getJson, httpsUrl, type SourceHttpOptions } from "./http.ts";
import { cleanDescription, htmlToText, inferExperienceLevel, inferJobType } from "./normalize.ts";
import type { JobPage, JobSource, NormalizedJob } from "./types.ts";

/**
 * Remote OK public API (task T34): GET https://remoteok.com/api returns the latest remote jobs in one
 * array; its first element is a legal notice, not a job. Terms (in that notice, read 2026-12-15, recorded
 * in docs/Memory.md): link back to the job's URL on Remote OK with a followed link (no "nofollow") and
 * name Remote OK as the source; never use the Remote OK logo. So the Apply link is the Remote OK page, and
 * the UI shows "Jobs via Remote OK". One request per sweep.
 */

const jobSchema = z.object({
  id: z.union([z.string(), z.number()]),
  position: z.string().min(1),
  company: z.string().min(1),
  url: z.string(),
  description: z.string().nullish(),
  location: z.string().nullish(),
  date: z.string().nullish(),
  tags: z.array(z.string()).nullish(),
});

export function normalizeRemoteOkJob(raw: unknown): NormalizedJob | null {
  const parsed = jobSchema.safeParse(raw);
  if (!parsed.success) return null;
  const job = parsed.data;
  const applyUrl = httpsUrl(job.url);
  if (!applyUrl) return null;

  const title = htmlToText(job.position);
  const tags = (job.tags ?? []).join(", ");
  const text = htmlToText(job.description ?? "");
  const description = cleanDescription(
    tags ? `${text}\n\nTags: ${tags}` : text,
    JOB_SOURCES.maxDescriptionChars,
  );
  const place = job.location?.trim();
  return {
    source: "remoteok",
    sourceKind: "api",
    sourceJobId: String(job.id),
    title,
    companyName: htmlToText(job.company),
    location: place ? `Remote (${place})` : "Remote (worldwide)",
    workMode: "remote",
    jobType: inferJobType(title) ?? inferJobType(text.slice(0, 3000)),
    experienceLevel: inferExperienceLevel(title, description),
    description,
    applyUrl,
    postedAt: toDate(job.date),
    raw: { board: "feed", id: String(job.id) },
  };
}

export function createRemoteOkSource(opts: { http: SourceHttpOptions }): JobSource {
  return {
    id: "remoteok",
    kind: "api",
    async crawl(): Promise<JobPage> {
      try {
        const body = z
          .array(z.unknown())
          .parse(await getJson("remoteok", "https://remoteok.com/api", opts.http));
        // The first element is the legal notice; jobs without a position (like it) are dropped anyway.
        const jobs = body.map(normalizeRemoteOkJob).filter((j): j is NormalizedJob => j !== null);
        return { jobs, completedScope: "feed" };
      } catch (error) {
        const reason = error instanceof z.ZodError ? "bad_shape" : failureReason(error);
        return { jobs: [], errors: 1, errorSummary: [`remoteok feed: ${reason}`] };
      }
    },
  };
}
