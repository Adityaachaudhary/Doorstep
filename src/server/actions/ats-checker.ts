"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { PUBLIC_ATS } from "@/config/constants";
import { isSupabaseConfigured } from "@/config/env";
import { scoreResume, type AtsReport } from "@/lib/documents/ats";
import { hasUsableText, normalizeResumeText } from "@/lib/documents/parse";
import { profileFromText } from "@/lib/documents/text-profile";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { hashNetworkAddress } from "@/server/services/preview";
import { recordPublicToolUse } from "@/server/services/public-tools";

/**
 * The free public ATS checker (task T44, D-071). Same deterministic scoring as the signed-in check, with the
 * resume details read from the pasted text by fixed rules. No AI call. Nothing is stored or logged except a
 * count per hashed network address (3 a day).
 */
const inputSchema = z.object({
  resume: z
    .string()
    .max(PUBLIC_ATS.maxResumeChars * 2)
    .transform((v) => v.slice(0, PUBLIC_ATS.maxResumeChars)),
  jobTitle: z
    .string()
    .max(200)
    .default("")
    .transform((v) => v.replace(/\s+/g, " ").trim()),
  jobDescription: z
    .string()
    .max(PUBLIC_ATS.maxJobChars * 2)
    .default("")
    .transform((v) => v.slice(0, PUBLIC_ATS.maxJobChars).trim()),
  role: z
    .string()
    .max(80)
    .default("")
    .transform((v) => v.replace(/\s+/g, " ").trim()),
});

export async function publicAtsCheckAction(
  input: unknown,
): Promise<ActionResult<{ score: number; report: AtsReport; left: number }>> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "The text is too long. Paste only your resume.");
  const text = normalizeResumeText(parsed.data.resume);
  if (!hasUsableText(text)) {
    return fail("VALIDATION", "Paste the full text of your resume. It looks too short to check.", {
      resume: ["Paste the full text of your resume."],
    });
  }
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "The checker is not available yet.");
    const head = await headers();
    const address = head.get("x-forwarded-for")?.split(",")[0]?.trim() || head.get("x-real-ip") || "unknown";
    const hash = hashNetworkAddress(address);
    if (!rateLimit(`public-ats:${hash}`, PUBLIC_ATS.perMinute, 60_000).allowed) {
      return fail("RATE_LIMITED", "Too many checks at once. Wait a minute and try again.");
    }
    const left = await recordPublicToolUse("ats_check", hash, PUBLIC_ATS.perDay, 24);

    const { jobTitle, jobDescription, role } = parsed.data;
    const job = jobDescription ? { title: jobTitle || "This job", description: jobDescription } : null;
    const scored = scoreResume({
      text,
      profile: profileFromText(text),
      targetRoles: role ? [role] : [],
      job,
    });
    const report: AtsReport = {
      version: 1,
      checks: scored.checks,
      keywords: scored.keywords,
      words: scored.words,
      job: job ? { id: "public", title: job.title, company: "" } : null,
      suggestions: [],
      suggestionsStatus: "unavailable",
    };
    logger.info("public_ats.checked", { score: scored.score, withJob: Boolean(job) });
    return ok({ score: scored.score, report, left });
  } catch (error) {
    return toFailure(error, (e) => logger.error("public_ats.error", { e: e as Error }));
  }
}
