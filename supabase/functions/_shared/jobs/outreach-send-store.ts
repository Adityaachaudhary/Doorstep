// GENERATED from src/lib/outreach/send-store.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { SyncStoreError, type RpcClient } from "./sync-store.ts";
import type { ClaimedSend, SendStore } from "./outreach-send.ts";

/**
 * SendStore backed by the database functions of migrations 0021 and 0028 (tasks T22, T39), called with the service role
 * key. Errors carry the Postgres code only; messages can quote email text.
 */

async function call<T>(client: RpcClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new SyncStoreError(fn, error.code ?? "unknown");
  return data as T;
}

interface ClaimRow {
  out_message_id: string;
  out_user_id: string;
  out_idempotency_key: string;
  out_subject: string;
  out_body: string;
  out_to_email: string;
  out_from_email: string;
  out_from_name: string | null;
  out_refresh_token_encrypted: string;
  out_optout_token: string;
  out_is_followup: boolean | null;
  out_thread_id: string | null;
  out_in_reply_to: string | null;
  out_references: string[] | null;
}

export function createSupabaseSendStore(client: RpcClient): SendStore {
  return {
    async claim(options): Promise<ClaimedSend[]> {
      const rows = await call<ClaimRow[] | null>(client, "claim_outreach_sends", {
        p_limit: options.limit,
        p_plan_caps: options.planCaps,
        p_default_cap: options.defaultCap,
        p_min_spacing_minutes: options.minSpacingMinutes,
        p_window_start_hour: options.windowStartHourUtc,
        p_stuck_minutes: options.stuckMinutes,
      });
      return (rows ?? []).map((r) => ({
        id: r.out_message_id,
        userId: r.out_user_id,
        idempotencyKey: r.out_idempotency_key,
        subject: r.out_subject,
        body: r.out_body,
        to: r.out_to_email,
        fromEmail: r.out_from_email,
        fromName: r.out_from_name ?? "",
        refreshTokenEncrypted: r.out_refresh_token_encrypted,
        optOutToken: r.out_optout_token,
        isFollowup: r.out_is_followup === true,
        threadId: r.out_thread_id ?? null,
        inReplyTo: r.out_in_reply_to ?? null,
        references: (r.out_references ?? []).filter((x): x is string => typeof x === "string"),
      }));
    },
    async complete(id, key, ids) {
      await call(client, "complete_outreach_send", {
        p_id: id,
        p_key: key,
        p_gmail_message_id: ids.messageId,
        p_gmail_thread_id: ids.threadId,
        p_rfc_message_id: ids.rfcMessageId,
      });
    },
    async fail(id, key, code, unknown) {
      await call(client, "fail_outreach_send", { p_id: id, p_key: key, p_code: code, p_unknown: unknown });
    },
    async release(id, key, retryMinutes) {
      await call(client, "release_outreach_send", { p_id: id, p_key: key, p_retry_minutes: retryMinutes });
    },
    async attachment(id) {
      const rows = await call<Array<{
        attach: boolean | null;
        path: string | null;
        name: string | null;
      }> | null>(client, "outreach_attachment", { p_id: id });
      const row = rows?.[0];
      return row ? { attach: row.attach === true, path: row.path ?? null, name: row.name ?? null } : null;
    },
  };
}
