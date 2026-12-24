import "server-only";
import { getPublicEnv } from "@/config/env";
import { TARGET_COMPANIES } from "@/config/constants";
import { detectBoard, probeBoard, type DetectedBoard } from "@/lib/companies/ats-detect";
import { parseTargetList, type TargetEntry } from "@/lib/companies/target";
import { AppError } from "@/lib/errors";
import { doorstepUserAgent, type SourceHttpOptions } from "@/lib/jobs-sources/http";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { userPlan } from "./usage";

/**
 * The user's own target companies (task T40, D-067). The user pastes names, domains or careers links under
 * Outreach. Careers links on a known ATS host are checked at once; a few domains are checked for a board while
 * the user waits and the rest by the registry within minutes (refresh-company-boards). Jobs from a company
 * with a board join the user's matches; a company with a recent, dated signal (T38) joins their leads.
 */

export type TargetStatus = "pending" | "board_found" | "lead" | "none";

export interface TargetCompanyItem {
  id: string;
  label: string;
  domain: string | null;
  status: TargetStatus;
  /** Open jobs on the board when it was last checked. */
  jobCount: number | null;
  createdAt: string;
}

export interface AddTargetsResult {
  added: number;
  duplicates: number;
  overLimit: number;
  invalid: number;
  /** Entries past the per-paste maximum, not read. */
  notRead: number;
  dailyLimit: number;
}

interface Row {
  id: string;
  input: string;
  domain: string | null;
  name: string | null;
  status: TargetStatus;
  board_id: string | null;
  created_at: string;
}

export async function listTargetCompanies(userId: string): Promise<TargetCompanyItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("user_target_companies")
    .select("id, input, domain, name, status, board_id, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(TARGET_COMPANIES.listLimit);
  if (error) {
    logger.error("targets.list_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your companies could not be loaded.");
  }
  const rows = (data ?? []) as Row[];
  // Boards are service-only (T35); read just the job counts of the user's own boards.
  const boardIds = [...new Set(rows.map((r) => r.board_id).filter((id): id is string => !!id))];
  const counts = new Map<string, number | null>();
  if (boardIds.length) {
    const { data: boards } = await createAdminClient()
      .from("company_boards")
      .select("id, job_count")
      .in("id", boardIds);
    for (const b of (boards ?? []) as Array<{ id: string; job_count: number | null }>)
      counts.set(b.id, b.job_count);
  }
  return rows.map((r) => ({
    id: r.id,
    label: r.name ?? r.domain ?? r.input,
    domain: r.domain,
    status: r.status,
    jobCount: r.board_id ? (counts.get(r.board_id) ?? null) : null,
    createdAt: r.created_at,
  }));
}

function httpOptions(): SourceHttpOptions {
  return {
    userAgent: doorstepUserAgent(getPublicEnv().NEXT_PUBLIC_APP_URL),
    timeoutMs: TARGET_COMPANIES.inlineTimeoutMs,
    maxTries: 1,
  };
}

/** A careers link on an ATS host becomes a board when that board answers with jobs. */
async function withCheckedBoard(entry: TargetEntry, http: SourceHttpOptions) {
  const base = { input: entry.input, domain: entry.domain ?? null, name: entry.name ?? null };
  if (!entry.board) return base;
  try {
    const probe = await probeBoard(entry.board.ats, entry.board.token, http);
    if (probe.ok && probe.jobCount > 0) {
      const companyName = probe.boardName ?? entry.name ?? entry.board.token;
      return {
        ...base,
        name: companyName,
        board: { ...entry.board, company_name: companyName, job_count: probe.jobCount },
      };
    }
  } catch {
    // Unreachable right now: kept as a name the user can see; they may paste the company's site instead.
  }
  return base;
}

const deadline = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function addTargetCompanies(userId: string, text: string): Promise<AddTargetsResult> {
  const { entries, invalid, skipped } = parseTargetList(text);
  if (entries.length === 0) {
    throw new AppError("VALIDATION", "Add at least one company name, website or careers link.");
  }
  const plan = await userPlan(userId);
  const dailyLimit = plan.id === "free" ? TARGET_COMPANIES.freePerDay : TARGET_COMPANIES.paidPerDay;
  const http = httpOptions();
  const rows = await Promise.all(entries.map((e) => withCheckedBoard(e, http)));

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("add_target_companies", {
    p_user_id: userId,
    p_rows: rows,
    p_daily_limit: dailyLimit,
  });
  if (error) {
    logger.error("targets.add_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your companies could not be saved. Try again in a moment.");
  }
  const result = (data ?? {}) as {
    added?: number;
    duplicates?: number;
    over_limit?: number;
    invalid?: number;
    pending?: Array<{ id: string; domain: string; name: string }>;
  };

  // A few boards are looked for now; the registry checks the rest (and these again, if not found) shortly.
  const pending = (result.pending ?? []).slice(0, TARGET_COMPANIES.inlineChecks);
  if (pending.length) {
    const checks = Promise.all(
      pending.map(async (p) => {
        try {
          const board: DetectedBoard | null = await detectBoard(
            { name: p.name, domain: p.domain },
            http,
            TARGET_COMPANIES.inlineMaxProbes,
          );
          if (!board) return;
          await admin.rpc("record_candidate_result", {
            p_domain: p.domain,
            p_status: "found",
            p_board: {
              ats: board.ats,
              token: board.token,
              company_name: board.companyName,
              job_count: board.jobCount,
            },
          });
        } catch {
          // Left for the registry's own check.
        }
      }),
    );
    await Promise.race([checks, deadline(TARGET_COMPANIES.inlineTimeoutMs * 2)]);
    const resolved = await admin.rpc("resolve_target_companies", { p_user_id: userId });
    if (resolved.error) logger.warn("targets.resolve_failed", { code: resolved.error.code });
  }

  return {
    added: Number(result.added ?? 0),
    duplicates: Number(result.duplicates ?? 0),
    overLimit: Number(result.over_limit ?? 0),
    invalid: invalid.length + Number(result.invalid ?? 0),
    notRead: skipped,
    dailyLimit,
  };
}

export async function removeTargetCompany(userId: string, id: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("user_target_companies").delete().eq("id", id).eq("user_id", userId);
  if (error) {
    logger.error("targets.remove_failed", { code: error.code });
    throw new AppError("INTERNAL", "That company could not be removed.");
  }
}
