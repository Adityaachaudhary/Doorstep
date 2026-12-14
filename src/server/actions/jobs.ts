"use server";

import { revalidatePath } from "next/cache";
import { isSupabaseConfigured } from "@/config/env";
import { AppError, fail, ok, type ActionResult } from "@/lib/errors";
import { parseJobFilters } from "@/lib/jobs/filters";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import { getMoreJobs, type FeedPage } from "@/server/services/jobs";
import { z } from "zod";

const schema = z.object({ jobId: z.string().uuid(), state: z.enum(["new", "saved", "hidden"]) });

/** Save, hide or restore a job in the user's own feed. RLS and column privileges allow only `state`. */
export async function setMatchStateAction(input: unknown): Promise<ActionResult<null>> {
  if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "That job could not be updated.");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");

  const { error } = await supabase
    .from("job_matches")
    .update({ state: parsed.data.state })
    .eq("user_id", user.id)
    .eq("job_id", parsed.data.jobId);
  if (error) {
    logger.error("jobs.set_state_failed", { code: error.code });
    return fail("INTERNAL", "We could not update that job. Please try again.");
  }
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  return ok(null);
}

const moreSchema = z.object({ query: z.string().max(2000), cursor: z.string().min(1).max(300) });

/** "Show more" on the jobs feed: the next page for the same filters (the page's query string). */
export async function loadMoreJobsAction(input: unknown): Promise<ActionResult<FeedPage>> {
  if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
  const parsed = moreSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Those jobs could not be loaded. Reload the page.");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");

  const params = Object.fromEntries(new URLSearchParams(parsed.data.query).entries());
  try {
    return ok(await getMoreJobs(parseJobFilters(params), parsed.data.cursor));
  } catch (error) {
    if (error instanceof AppError) return fail(error.code, error.message);
    logger.error("jobs.more_failed", { name: error instanceof Error ? error.name : "unknown" });
    return fail("INTERNAL", "Those jobs could not be loaded. Try again in a moment.");
  }
}
