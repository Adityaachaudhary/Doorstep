"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getCurrentUser } from "@/server/services/auth";
import { setDigestEnabled } from "@/server/services/digest-settings";

export async function setDigestEnabledAction(enabled: unknown): Promise<ActionResult<null>> {
  const parsed = z.boolean().safeParse(enabled);
  if (!parsed.success) return fail("VALIDATION", "That setting could not be saved.");
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
    const user = await getCurrentUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    await setDigestEnabled(user.id, parsed.data);
    revalidatePath("/settings");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("notifications.digest_error", { e: e as Error }));
  }
}
