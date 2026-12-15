// GENERATED from src/lib/companies/registry.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { COMPANY_BOARDS } from "./constants.ts";
import { failureReason, getJson, type SourceHttpOptions } from "./http.ts";
import {
  type DetectableAts,
  DETECTABLE_ATS,
  detectBoard,
  type DetectedBoard,
  probeBoard,
} from "./companies-ats-detect.ts";
import { type CandidateCompany, parseYcHiring, YC_HIRING_URL } from "./companies-discovery.ts";

/**
 * Company registry upkeep (task T35), run by the `refresh-company-boards` Edge Function. Runtime-neutral:
 * the store is the database (registry-store.ts) in production and an in-memory fake in tests.
 *
 * A normal call: adds employers seen in aggregator jobs as candidates, checks a few candidates for a board,
 * and re-checks a few known boards (pausing boards that stop answering). The daily "import-yc" call adds
 * YC companies that are hiring. Every step is isolated: one failing step never stops the others.
 */

export interface ClaimedCandidate {
  domain: string;
  name: string;
  country: string | null;
}

export interface BoardToCheck {
  id: string;
  ats: string;
  token: string;
  portal: string | null;
  region: string | null;
}

export interface RegistryStore {
  addCandidates(rows: CandidateCompany[]): Promise<number>;
  collectEmployerCandidates(limit: number): Promise<number>;
  claimCandidates(batch: number, retryDays: number, maxAttempts: number): Promise<ClaimedCandidate[]>;
  recordCandidate(
    domain: string,
    status: "found" | "none" | "error",
    board: DetectedBoard | null,
  ): Promise<void>;
  claimBoardsToCheck(batch: number, days: number): Promise<BoardToCheck[]>;
  recordBoardCheck(
    id: string,
    ok: boolean,
    jobCount: number | null,
    pauseAfter: number,
  ): Promise<string | null>;
}

export interface RefreshSummary {
  task: "refresh" | "import-yc";
  candidatesAdded: number;
  candidatesChecked: number;
  boardsFound: number;
  noBoard: number;
  candidateErrors: number;
  boardsChecked: number;
  boardsPaused: number;
  /** Short reasons only: a step name and an error code, never company names or response bodies. */
  errors: string[];
}

const empty = (task: RefreshSummary["task"]): RefreshSummary => ({
  task,
  candidatesAdded: 0,
  candidatesChecked: 0,
  boardsFound: 0,
  noBoard: 0,
  candidateErrors: 0,
  boardsChecked: 0,
  boardsPaused: 0,
  errors: [],
});

const codeOf = (error: unknown): string =>
  error && typeof error === "object" && "code" in error && typeof error.code === "string"
    ? `db_${error.code}`
    : failureReason(error);

/** Adds YC companies that are hiring as candidates, in chunks. */
export async function importYcCandidates(input: {
  store: RegistryStore;
  http: SourceHttpOptions;
  chunkSize?: number;
}): Promise<RefreshSummary> {
  const summary = empty("import-yc");
  try {
    const companies = parseYcHiring(await getJson("yc-oss", YC_HIRING_URL, input.http));
    const size = input.chunkSize ?? 500;
    for (let i = 0; i < companies.length; i += size) {
      summary.candidatesAdded += await input.store.addCandidates(companies.slice(i, i + size));
    }
  } catch (error) {
    summary.errors.push(`import-yc: ${codeOf(error)}`);
  }
  return summary;
}

export async function refreshCompanyBoards(input: {
  store: RegistryStore;
  http: SourceHttpOptions;
  settings?: Partial<Record<keyof typeof COMPANY_BOARDS, number>>;
}): Promise<RefreshSummary> {
  const s = { ...COMPANY_BOARDS, ...input.settings };
  const { store, http } = input;
  const summary = empty("refresh");

  try {
    summary.candidatesAdded += await store.collectEmployerCandidates(s.employerCandidatesPerCall);
  } catch (error) {
    summary.errors.push(`collect: ${codeOf(error)}`);
  }

  let candidates: ClaimedCandidate[] = [];
  try {
    candidates = await store.claimCandidates(s.candidatesPerCall, s.retryDays, s.maxAttempts);
  } catch (error) {
    summary.errors.push(`claim-candidates: ${codeOf(error)}`);
  }
  for (const c of candidates) {
    summary.candidatesChecked += 1;
    try {
      const board = await detectBoard({ name: c.name, domain: c.domain }, http, s.maxProbesPerCandidate);
      await store.recordCandidate(c.domain, board ? "found" : "none", board);
      if (board) summary.boardsFound += 1;
      else summary.noBoard += 1;
    } catch (error) {
      summary.candidateErrors += 1;
      summary.errors.push(`detect: ${codeOf(error)}`);
      try {
        await store.recordCandidate(c.domain, "error", null);
      } catch {
        // The claim expires after 30 minutes and the candidate is tried again.
      }
    }
  }

  let boards: BoardToCheck[] = [];
  try {
    boards = await store.claimBoardsToCheck(s.boardsCheckedPerCall, s.recheckDays);
  } catch (error) {
    summary.errors.push(`claim-boards: ${codeOf(error)}`);
  }
  for (const b of boards) {
    if (!DETECTABLE_ATS.includes(b.ats as DetectableAts)) continue;
    summary.boardsChecked += 1;
    let ok = false;
    let jobCount: number | null = null;
    try {
      const probe = await probeBoard(b.ats as DetectableAts, b.token, http, b.region);
      ok = probe.ok;
      jobCount = probe.ok ? probe.jobCount : null;
    } catch (error) {
      summary.errors.push(`check: ${codeOf(error)}`);
    }
    try {
      const status = await store.recordBoardCheck(b.id, ok, jobCount, s.pauseAfterFailures);
      if (status === "paused") summary.boardsPaused += 1;
    } catch (error) {
      summary.errors.push(`record-check: ${codeOf(error)}`);
    }
  }
  return summary;
}
