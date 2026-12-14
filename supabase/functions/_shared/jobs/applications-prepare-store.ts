// GENERATED from src/lib/applications/prepare-store.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { SyncStoreError, type RpcClient } from "./sync-store.ts";
import type { ClaimedApplication, PreparationStore } from "./applications-prepare.ts";

/**
 * PreparationStore backed by the database functions of migration 0018 (task T18), called with the service
 * role key. Errors carry the Postgres code only; messages can quote resume or letter text.
 */

async function call<T>(client: RpcClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new SyncStoreError(fn, error.code ?? "unknown");
  return data as T;
}

interface ClaimRow {
  application_id: string;
  job_title: string | null;
  company_name: string | null;
  job_description: string | null;
  resume_snapshot: unknown;
}

export function createSupabasePreparationStore(client: RpcClient): PreparationStore {
  return {
    async claim(limit, stuckMinutes, maxAttempts): Promise<ClaimedApplication[]> {
      const rows = await call<ClaimRow[] | null>(client, "claim_application_preparations", {
        p_limit: limit,
        p_stuck_minutes: stuckMinutes,
        p_max_attempts: maxAttempts,
      });
      return (rows ?? []).map((r) => ({
        id: r.application_id,
        job: {
          title: r.job_title ?? "",
          company: r.company_name ?? "",
          description: r.job_description ?? "",
        },
        resumeSnapshot: r.resume_snapshot,
      }));
    },
    async complete(id, result) {
      await call(client, "complete_application_preparation", {
        p_id: id,
        p_tailored_resume: result.tailoredResume,
        p_cover_letter: result.coverLetter,
        p_ai_flags: result.flags,
      });
    },
    async fail(id, reason) {
      await call(client, "fail_application_preparation", { p_id: id, p_reason: reason });
    },
  };
}
