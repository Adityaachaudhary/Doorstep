"use server";

import { revalidatePath } from "next/cache";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getCurrentUser } from "@/server/services/auth";
import { disconnectGmail } from "@/server/services/gmail";

/** Disconnect Gmail (task T20): revokes the token at Google and deletes the stored connection. */
export async function disconnectGmailAction(): Promise<ActionResult<{ revokedAtGoogle: boolean }>> {
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
    const user = await getCurrentUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    const result = await disconnectGmail(user.id);
    revalidatePath("/settings");
    return ok(result);
  } catch (error) {
    return toFailure(error, (e) => logger.error("gmail.disconnect_error", { e: e as Error }));
  }
}
