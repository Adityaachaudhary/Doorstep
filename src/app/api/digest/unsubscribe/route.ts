import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { OPTOUT } from "@/config/constants";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Turns the daily digest off (task T42). Two callers: the confirm form on /digest/unsubscribe/[token] (field
 * "token", answered with a redirect) and a mail client's one-click unsubscribe (RFC 8058: a POST to the
 * List-Unsubscribe link, token in the query, answered with 200). Never a GET. The answer is the same for a
 * known and an unknown token, and logs carry no token.
 */
const tokenSchema = z.string().uuid();

export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const fromForm = form?.get("token");
  const oneClick = typeof fromForm !== "string";
  const raw = oneClick ? (request.nextUrl.searchParams.get("token") ?? "") : fromForm;
  const back = (result: "done" | "error" | "limited") =>
    oneClick
      ? new NextResponse(result === "done" ? "Unsubscribed" : "Try again later", {
          status: result === "done" ? 200 : 429,
        })
      : NextResponse.redirect(
          new URL(`/digest/unsubscribe/${encodeURIComponent(raw)}?result=${result}`, request.nextUrl.origin),
          303,
        );

  const parsed = tokenSchema.safeParse(raw);
  if (!parsed.success) return back("done");

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(`digest-unsub:${ip}`, OPTOUT.perMinute, 60_000).allowed) return back("limited");
  if (!isSupabaseConfigured()) return back("error");

  const { error } = await createAdminClient().rpc("digest_unsubscribe", { p_token: parsed.data });
  if (error) {
    logger.error("digest.unsubscribe_failed", { code: error.code });
    return back("error");
  }
  logger.info("digest.unsubscribed");
  return back("done");
}
