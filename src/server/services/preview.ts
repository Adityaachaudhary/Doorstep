import "server-only";
import { createHash } from "node:crypto";
import { PREVIEW } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import type { PreviewAnswers, PreviewJob } from "@/lib/preview/quiz";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ExperienceLevel, WorkMode } from "@/types/domain";

/**
 * The public preview (task T42, D-069). Runs preview_matches with the service role; the database counts
 * previews per network address (a SHA-256, kept at most a day, never the address itself) so the limit holds
 * across server instances. No AI call and no account data.
 */

export function hashNetworkAddress(address: string): string {
  return createHash("sha256").update(`doorstep-preview:${address.trim().toLowerCase()}`).digest("hex");
}

export async function previewMatches(answers: PreviewAnswers, addressHash: string): Promise<PreviewJob[]> {
  const { data, error } = await createAdminClient().rpc("preview_matches", {
    p_filters: answers,
    p_ip_hash: addressHash,
    p_per_hour: PREVIEW.perHour,
  });
  if (error) {
    if (error.message?.includes("preview_rate_limited")) {
      throw new AppError(
        "RATE_LIMITED",
        "You have run a lot of previews. Try again in an hour, or sign up to see all your matches.",
      );
    }
    logger.error("preview.failed", { code: error.code });
    throw new AppError("INTERNAL", "The preview could not load. Try again in a moment.");
  }
  const rows = (data ?? []) as Array<{
    title: string;
    company_name: string;
    location: string | null;
    work_mode: WorkMode | null;
    experience_level: ExperienceLevel | null;
    posted_at: string | null;
  }>;
  return rows.map((r) => ({
    title: r.title,
    company: r.company_name,
    location: r.location,
    workMode: r.work_mode,
    level: r.experience_level,
    postedAt: r.posted_at,
  }));
}
