import type { ScraperAdapter } from "./adapters/types.mts";
import type { ScraperApproval } from "./approvals.mts";

/**
 * The gate (rules.md section 17): an adapter runs only when its id is in SCRAPER_SOURCES_ENABLED, it exists,
 * and it has a recorded approval with legal advice noted. Everything else is refused, with a reason.
 */

export type RefusalReason = "bad_id" | "unknown_adapter" | "not_approved" | "no_legal_advice" | "duplicate";

export interface GateResult {
  run: ScraperAdapter[];
  refused: { id: string; reason: RefusalReason }[];
}

const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
const NO_ADVICE = /^\s*(|none|no|n\/a|not received|pending|tbd)\s*$/i;

export function parseEnabledIds(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
}

export function resolveAdapters(
  enabledIds: readonly string[],
  adapters: readonly ScraperAdapter[],
  approvals: readonly ScraperApproval[],
): GateResult {
  const result: GateResult = { run: [], refused: [] };
  const seen = new Set<string>();
  for (const id of enabledIds) {
    if (seen.has(id)) {
      result.refused.push({ id, reason: "duplicate" });
      continue;
    }
    seen.add(id);
    if (!ID.test(id)) {
      result.refused.push({ id: "(invalid)", reason: "bad_id" });
      continue;
    }
    const adapter = adapters.find((a) => a.id === id);
    if (!adapter) {
      result.refused.push({ id, reason: "unknown_adapter" });
      continue;
    }
    const approval = approvals.find((a) => a.id === id);
    if (!approval) {
      result.refused.push({ id, reason: "not_approved" });
      continue;
    }
    if (NO_ADVICE.test(approval.legalAdvice)) {
      result.refused.push({ id, reason: "no_legal_advice" });
      continue;
    }
    result.run.push(adapter);
  }
  return result;
}
