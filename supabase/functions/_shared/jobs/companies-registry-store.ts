// GENERATED from src/lib/companies/registry-store.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { JobBoard } from "./job-boards.ts";
import type { RpcClient } from "./sync-store.ts";
import type { DetectedBoard } from "./companies-ats-detect.ts";
import type { CandidateCompany } from "./companies-discovery.ts";
import type { BoardToCheck, ClaimedCandidate, RegistryStore } from "./companies-registry.ts";

/**
 * RegistryStore backed by the database functions of migration 0025 (task T35). Runtime-neutral: it needs
 * only supabase-js's `rpc`, called with the service role key. Errors carry the Postgres code only.
 */

export class RegistryStoreError extends Error {
  readonly fn: string;
  readonly code: string;
  constructor(fn: string, code: string) {
    super(`${fn} failed (${code})`);
    this.name = "RegistryStoreError";
    this.fn = fn;
    this.code = code;
  }
}

async function call(client: RpcClient, fn: string, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new RegistryStoreError(fn, error.code ?? "unknown");
  return data;
}

const asNumber = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const asRows = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export function createSupabaseRegistryStore(client: RpcClient): RegistryStore {
  return {
    async addCandidates(rows: CandidateCompany[]) {
      return asNumber(await call(client, "add_company_candidates", { p_rows: rows }));
    },
    async collectEmployerCandidates(limit) {
      return asNumber(await call(client, "collect_employer_candidates", { p_limit: limit }));
    },
    async claimCandidates(batch, retryDays, maxAttempts) {
      return asRows<ClaimedCandidate>(
        await call(client, "claim_company_candidates", {
          p_batch: batch,
          p_retry_days: retryDays,
          p_max_attempts: maxAttempts,
        }),
      );
    },
    async recordCandidate(domain, status, board: DetectedBoard | null) {
      await call(client, "record_candidate_result", {
        p_domain: domain,
        p_status: status,
        p_board: board
          ? { ats: board.ats, token: board.token, company_name: board.companyName, job_count: board.jobCount }
          : null,
      });
    },
    async claimBoardsToCheck(batch, days) {
      return asRows<BoardToCheck>(
        await call(client, "claim_boards_to_check", { p_batch: batch, p_days: days }),
      );
    },
    async recordBoardCheck(id, ok, jobCount, pauseAfter) {
      const status = await call(client, "record_board_check", {
        p_id: id,
        p_ok: ok,
        p_job_count: jobCount,
        p_pause_after: pauseAfter,
      });
      return typeof status === "string" ? status : null;
    },
  };
}

/** Board lists per ATS for the crawl sources, read from `list_company_boards()`. */
export type BoardLists = Partial<Record<string, JobBoard[]>>;

export async function loadBoardLists(client: RpcClient): Promise<BoardLists> {
  const rows = asRows<{
    ats: string;
    token: string;
    company_name: string;
    domain: string | null;
    portal: string | null;
    region: string | null;
  }>(await call(client, "list_company_boards"));
  const lists: BoardLists = {};
  for (const r of rows) {
    const board: JobBoard = { token: r.token, company: r.company_name };
    if (r.domain) board.domain = r.domain;
    if (r.portal) board.portal = r.portal;
    if (r.region === "eu" || r.region === "global") board.region = r.region;
    (lists[r.ats] ??= []).push(board);
  }
  return lists;
}
