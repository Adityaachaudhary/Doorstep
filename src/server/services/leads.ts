import "server-only";
import { LEADS } from "@/config/constants";
import { signalKindLabel, signalLine } from "@/lib/leads/score";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";

/**
 * Company leads in the user's Outreach tab (T37, D-058): companies with a dated, linked signal and no posted
 * job. RLS shows only the user's own lead matches and the leads behind them. A lead whose signal is older
 * than LEADS.maxSignalAgeDays is not shown.
 */

export interface LeadItem {
  leadId: string;
  company: string;
  domain: string | null;
  location: string | null;
  kindLabel: string;
  /** "Raised a Series A (12 Dec 2026)". */
  signal: string;
  sourceUrl: string;
  founders: string[];
  reasons: string[];
  state: "new" | "saved";
  /** The user's open email for this lead, if any. */
  draftId: string | null;
}

type Joined<T> = T | T[] | null;
const one = <T>(v: Joined<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

function founderNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((f) => {
      if (!f || typeof f !== "object") return "";
      const name = typeof (f as { name?: unknown }).name === "string" ? (f as { name: string }).name : "";
      const title =
        typeof (f as { title?: unknown }).title === "string" ? (f as { title: string }).title : "";
      return [name.trim(), title.trim()].filter(Boolean).join(", ");
    })
    .filter(Boolean)
    .slice(0, 3);
}

export async function listLeads(userId: string, limit = 30): Promise<LeadItem[]> {
  const supabase = await createClient();
  const cutoff = new Date(Date.now() - LEADS.maxSignalAgeDays * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from("lead_matches")
    .select(
      "lead_id,score,reasons,state," +
        "lead:company_leads!inner(signal_kind,signal_date,signal_summary,source_url,location,founders,is_active," +
        "company:companies(name,domain))",
    )
    .eq("user_id", userId)
    .neq("state", "hidden")
    .eq("lead.is_active", true)
    .gte("lead.signal_date", cutoff)
    .order("score", { ascending: false })
    .limit(limit);
  if (error) {
    logger.error("leads.list_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your company leads could not be loaded. Try again in a moment.");
  }
  const rows = (data ?? []) as unknown as Array<{
    lead_id: string;
    reasons: string[] | null;
    state: "new" | "saved";
    lead: Joined<{
      signal_kind: string;
      signal_date: string;
      signal_summary: string;
      source_url: string;
      location: string | null;
      founders: unknown;
      company: Joined<{ name: string; domain: string | null }>;
    }>;
  }>;
  const ids = rows.map((r) => r.lead_id);
  const { data: drafts } = ids.length
    ? await supabase
        .from("outreach_messages")
        .select("id,lead_id")
        .eq("user_id", userId)
        .eq("type", "initial")
        .neq("status", "cancelled")
        .in("lead_id", ids)
    : { data: [] };
  const draftFor = new Map(
    ((drafts ?? []) as Array<{ id: string; lead_id: string }>).map((d) => [d.lead_id, d.id]),
  );

  return rows.flatMap((r) => {
    const lead = one(r.lead);
    if (!lead) return [];
    const company = one(lead.company);
    return [
      {
        leadId: r.lead_id,
        company: company?.name ?? "Company",
        domain: company?.domain ?? null,
        location: lead.location,
        kindLabel: signalKindLabel(lead.signal_kind),
        signal: signalLine(lead.signal_summary, lead.signal_date),
        sourceUrl: lead.source_url,
        founders: founderNames(lead.founders),
        reasons: r.reasons ?? [],
        state: r.state,
        draftId: draftFor.get(r.lead_id) ?? null,
      },
    ];
  });
}

/** Save, hide or restore a lead in the user's own list. RLS and column privileges allow only `state`. */
export async function setLeadState(userId: string, leadId: string, state: "new" | "saved" | "hidden") {
  const supabase = await createClient();
  const { error } = await supabase
    .from("lead_matches")
    .update({ state })
    .eq("user_id", userId)
    .eq("lead_id", leadId);
  if (error) {
    logger.error("leads.set_state_failed", { code: error.code });
    throw new AppError("INTERNAL", "We could not update that company. Please try again.");
  }
}
