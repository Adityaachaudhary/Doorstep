"use server";

import { cookies, headers } from "next/headers";
import { isSupabaseConfigured } from "@/config/env";
import { PREVIEW } from "@/config/constants";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { encodeAnswers, previewAnswersSchema, type PreviewJob } from "@/lib/preview/quiz";
import { rateLimit } from "@/lib/rate-limit";
import { hashNetworkAddress, previewMatches } from "@/server/services/preview";

/** The /start quiz (T42). Public: no sign-in. Keeps the answers in a cookie for onboarding step 1. */
export async function previewMatchesAction(input: unknown): Promise<ActionResult<{ jobs: PreviewJob[] }>> {
  const parsed = previewAnswersSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Check the highlighted answers.", parsed.error.flatten().fieldErrors);
  }
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "The preview is not available yet.");
    const head = await headers();
    const address = head.get("x-forwarded-for")?.split(",")[0]?.trim() || head.get("x-real-ip") || "unknown";
    const hash = hashNetworkAddress(address);
    if (!rateLimit(`preview:${hash}`, PREVIEW.perMinute, 60_000).allowed) {
      return fail("RATE_LIMITED", "Too many previews at once. Wait a minute and try again.");
    }
    const jobs = await previewMatches(parsed.data, hash);
    (await cookies()).set(PREVIEW.cookieName, encodeAnswers(parsed.data), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: PREVIEW.cookieDays * 24 * 60 * 60,
    });
    logger.info("preview.shown", { count: jobs.length });
    return ok({ jobs });
  } catch (error) {
    return toFailure(error, (e) => logger.error("preview.error", { e: e as Error }));
  }
}
