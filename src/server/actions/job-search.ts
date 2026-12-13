"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getCurrentUser } from "@/server/services/auth";
import { getLatestSearchRun, requestJobSearch, type SearchRunView } from "@/server/services/job-search";

const triggerSchema = z.enum(["onboarding", "manual"]);

async function signedInUserId(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  return (await getCurrentUser())?.id ?? null;
}

/**
 * Onboarding step 5 "Start" and Jobs > "Refresh jobs": queue a search (plan limit checked and counted in
 * the database). Returns the latest run so the screen can show progress right away.
 */
export async function requestJobSearchAction(trigger: unknown): Promise<ActionResult<SearchRunView | null>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const parsed = triggerSchema.safeParse(trigger ?? "manual");
    if (!parsed.success) return fail("VALIDATION", "This search could not be started.");
    await requestJobSearch(userId, parsed.data);
    revalidatePath("/jobs");
    revalidatePath("/onboarding");
    revalidatePath("/dashboard");
    return ok(await getLatestSearchRun(userId));
  } catch (error) {
    return toFailure(error, (e) => logger.error("job_search.request_error", { e: e as Error }));
  }
}

/** Polled by the progress screen and the refresh button while a search is queued or running. */
export async function getSearchStatusAction(): Promise<ActionResult<SearchRunView | null>> {
  try {
    const userId = await signedInUserId();
    if (!userId) return fail("UNAUTHENTICATED", "Sign in to continue.");
    return ok(await getLatestSearchRun(userId));
  } catch (error) {
    return toFailure(error, (e) => logger.error("job_search.status_error", { e: e as Error }));
  }
}
