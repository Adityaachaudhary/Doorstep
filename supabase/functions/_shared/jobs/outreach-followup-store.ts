// GENERATED from src/lib/outreach/followup-store.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { SyncStoreError, type RpcClient } from "./sync-store.ts";
import type { DueFollowup, FollowupStore } from "./outreach-followup.ts";

/**
 * FollowupStore backed by the database functions of migration 0028 (task T39), called with the service role
 * key. Errors carry the Postgres code only; messages can quote email text.
 */

async function call<T>(client: RpcClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new SyncStoreError(fn, error.code ?? "unknown");
  return data as T;
}

interface DueRow {
  out_root_id: string;
  out_user_id: string;
  out_step: number;
  out_subject: string;
  out_body: string;
  out_job_title: string | null;
  out_company: string | null;
  out_contact_name: string | null;
  out_candidate_name: string | null;
}

export function createSupabaseFollowupStore(client: RpcClient): FollowupStore {
  return {
    async claimDue(days, limit): Promise<DueFollowup[]> {
      const rows = await call<DueRow[] | null>(client, "claim_due_followups", {
        p_days: [...days],
        p_limit: limit,
      });
      return (rows ?? []).map((r) => ({
        rootId: r.out_root_id,
        userId: r.out_user_id,
        step: r.out_step,
        subject: r.out_subject,
        firstEmail: r.out_body,
        jobTitle: r.out_job_title ?? "",
        company: r.out_company ?? "",
        contactName: r.out_contact_name ?? "",
        candidateName: r.out_candidate_name ?? "",
      }));
    },
    async create({ rootId, step, subject, body, days }) {
      const id = await call<string | null>(client, "create_followup_draft", {
        p_root_id: rootId,
        p_step: step,
        p_subject: subject,
        p_body: body,
        p_ai_flags: { version: 1, items: [] },
        p_days: [...days],
      });
      return typeof id === "string" ? id : null;
    },
  };
}
