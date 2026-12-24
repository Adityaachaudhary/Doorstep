import "server-only";
import { AppError } from "@/lib/errors";
import { safeWebsite, type HiringCompany, type HiringList } from "@/lib/hiring/lists";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

/** Free public tools (task T44, D-071): the per-address limit and the hiring lists, through the service role. */

export async function recordPublicToolUse(
  tool: string,
  addressHash: string,
  limit: number,
  windowHours: number,
): Promise<number> {
  const { data, error } = await createAdminClient().rpc("use_public_tool", {
    p_tool: tool,
    p_ip_hash: addressHash,
    p_limit: limit,
    p_window_hours: windowHours,
  });
  if (error) {
    if (error.message?.includes("public_tool_limited")) {
      throw new AppError(
        "RATE_LIMITED",
        "You have used all free checks for today. Try again tomorrow, or sign up for more.",
      );
    }
    logger.error("public_tool.use_failed", { code: error.code });
    throw new AppError("INTERNAL", "The check could not run. Try again in a moment.");
  }
  return typeof data === "number" ? data : 0;
}

export async function loadHiringList(list: HiringList, limit = 100): Promise<HiringCompany[]> {
  const { data, error } = await createAdminClient().rpc("hiring_list", {
    p_ats: list.ats,
    p_country: list.country,
    p_days: list.days,
    p_limit: limit,
  });
  if (error) {
    logger.error("hiring.list_failed", { code: error.code });
    throw new AppError("INTERNAL", "This list could not load.");
  }
  const rows = (data ?? []) as Array<{
    company_name: string;
    website: string;
    ats: string;
    country: string | null;
    job_count: number;
  }>;
  return rows.flatMap((r) => {
    const website = safeWebsite(r.website);
    return website
      ? [{ name: r.company_name, website, ats: r.ats, country: r.country, jobCount: r.job_count }]
      : [];
  });
}
