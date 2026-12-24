// GENERATED from src/lib/contacts/lookup-store.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { SyncStoreError, type RpcClient } from "./sync-store.ts";
import type { ClaimedCompany, ContactLookupStore, SavedLookup } from "./contacts-lookup.ts";
import type { FoundContact } from "./contacts-types.ts";

/**
 * ContactLookupStore backed by the database functions of migrations 0008 and 0016 (task T15), called with
 * the service role key. Errors carry the Postgres code only; messages can quote addresses.
 */

async function call<T>(client: RpcClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new SyncStoreError(fn, error.code ?? "unknown");
  return data as T;
}

const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

interface ClaimRow {
  id: string;
  name: string;
  domain: string;
  role_hints: string[] | null;
}

export function toContactRow(contact: FoundContact) {
  return {
    email: contact.email,
    email_status: contact.emailStatus,
    full_name: contact.fullName ?? null,
    title: contact.title ?? null,
    source: contact.source,
    role_kind: contact.roleKind ?? null,
    verified_at: contact.verifiedAt ?? null,
    found_from: contact.foundFrom ?? null,
  };
}

export function createSupabaseLookupStore(client: RpcClient): ContactLookupStore {
  return {
    async refreshStale(ttlDays) {
      return count(await call(client, "refresh_stale_lookups", { p_ttl_days: ttlDays }));
    },
    async applyKnownRoutes() {
      return count(await call(client, "apply_known_routes"));
    },
    async expirePending(maxHours) {
      return count(await call(client, "expire_pending_routes", { p_max_hours: maxHours }));
    },
    async claim(batch, dailyCap, retryMinutes): Promise<ClaimedCompany[]> {
      const rows = await call<ClaimRow[] | null>(client, "claim_contact_lookups", {
        p_batch: batch,
        p_daily_cap: dailyCap,
        p_retry_minutes: retryMinutes,
      });
      return (rows ?? []).map((r) => ({
        id: r.id,
        name: r.name,
        domain: r.domain,
        roleHints: (r.role_hints ?? []).filter((t): t is string => typeof t === "string"),
      }));
    },
    async save(companyId, contacts): Promise<SavedLookup> {
      const result = await call<{ stored?: unknown; valid?: unknown; status?: unknown } | null>(
        client,
        "save_company_lookup",
        { p_company_id: companyId, p_contacts: contacts.map(toContactRow) },
      );
      return {
        stored: count(result?.stored),
        valid: count(result?.valid),
        status: result?.status === "found" ? "found" : "not_found",
      };
    },
    async fail(companyId) {
      await call(client, "finalize_company_lookup", { p_company_id: companyId, p_status: "error" });
    },
  };
}
