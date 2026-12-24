import type { RpcClient } from "@/lib/jobs-sources/sync-store";
import type { LeadSignal } from "./feeds/types";
import type { LeadIngestStore } from "./ingest";

/** Saves feed signals through the service-only database function `ingest_company_leads` (migration 0030). */

export function toLeadPayload(s: LeadSignal) {
  return {
    company_name: s.companyName,
    domain: s.domain ?? null,
    signal_kind: s.kind,
    signal_date: s.date,
    signal_summary: s.summary,
    source_url: s.sourceUrl,
    source: s.source,
    description: s.description ?? null,
    location: s.location ?? null,
    tags: s.tags ?? [],
    founders: s.founders ?? [],
  };
}

export function createSupabaseLeadIngestStore(db: RpcClient): LeadIngestStore {
  return {
    async ingest(signals) {
      if (signals.length === 0) return { saved: 0, skipped: 0 };
      const { data, error } = await db.rpc("ingest_company_leads", { p_leads: signals.map(toLeadPayload) });
      if (error) throw new Error(`ingest_company_leads failed: ${error.code ?? "unknown"}`);
      const row = (Array.isArray(data) ? data[0] : data) as { saved?: number; skipped?: number } | null;
      return { saved: Number(row?.saved ?? 0), skipped: Number(row?.skipped ?? 0) };
    },
  };
}
