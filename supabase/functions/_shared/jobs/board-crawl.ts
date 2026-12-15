// GENERATED from src/lib/jobs-sources/board-crawl.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import type { JobBoard } from "./job-boards.ts";
import { failureReason } from "./http.ts";
import type { JobPage, NormalizedJob } from "./types.ts";

/**
 * Shared crawl loop for public ATS boards (task T34): ONE board per call, so the scheduled sync controls
 * pacing and stays inside the Edge Function CPU limit (D-036). The cursor is the index of the next board.
 * A board that fails is skipped and counted; it never stops the others, and its jobs are not retired
 * (no `completedScope`), so a flaky board never empties a feed.
 */
export async function crawlOneBoard(
  source: string,
  boards: JobBoard[],
  cursor: string | undefined,
  readBoard: (board: JobBoard) => Promise<NormalizedJob[]>,
): Promise<JobPage> {
  const index = cursor ? Number(cursor) : 0;
  const board = boards[index];
  if (!Number.isInteger(index) || !board) return { jobs: [] };
  const nextCursor = index + 1 < boards.length ? String(index + 1) : undefined;
  try {
    const jobs = await readBoard(board);
    return { jobs, nextCursor, completedScope: board.token };
  } catch (error) {
    const reason = error instanceof z.ZodError ? "bad_shape" : failureReason(error);
    return { jobs: [], nextCursor, errors: 1, errorSummary: [`${source} board ${board.token}: ${reason}`] };
  }
}

export function toDate(value: string | number | null | undefined): Date | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Keeps the normalised jobs, dropping the ones a normaliser refused (null). */
export const kept = (jobs: Array<NormalizedJob | null>): NormalizedJob[] =>
  jobs.filter((j): j is NormalizedJob => j !== null);
