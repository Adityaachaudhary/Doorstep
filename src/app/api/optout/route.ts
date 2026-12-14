import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/config/env";
import { OPTOUT } from "@/config/constants";
import { logger } from "@/lib/logger";
import { optOutReturnPath, optOutTokenSchema, type OptOutResult } from "@/lib/optout";
import { rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Confirms a recipient's opt-out (task T23). A plain form POST, so it works without JavaScript, and never a
 * GET: link scanners in mail clients open links, and must not opt anyone out. The database does the whole
 * opt-out in one transaction (confirm_optout, migration 0022). The answer is the same for a known and an
 * unknown token. Logs carry no token or address.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const raw = form?.get("token");
  const token = typeof raw === "string" ? raw : "";
  const back = (result: OptOutResult) =>
    NextResponse.redirect(new URL(optOutReturnPath(token, result), request.nextUrl.origin), 303);

  const parsed = optOutTokenSchema.safeParse(token);
  if (!parsed.success) return back("done");

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(`optout:${ip}`, OPTOUT.perMinute, 60_000).allowed) return back("limited");
  if (!isSupabaseConfigured()) return back("error");

  const { error } = await createAdminClient().rpc("confirm_optout", { p_token: parsed.data });
  if (error) {
    logger.error("optout.failed", { code: error.code });
    return back("error");
  }
  logger.info("optout.confirmed");
  return back("done");
}
