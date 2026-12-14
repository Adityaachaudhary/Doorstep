"use server";

import { revalidatePath } from "next/cache";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getCurrentUser } from "@/server/services/auth";
import { markAllNotificationsRead } from "@/server/services/notifications";

/** Marks the signed-in user's notifications as read (task T24). RLS limits the update to their own rows. */
export async function markNotificationsReadAction(): Promise<ActionResult<null>> {
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
    const user = await getCurrentUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    await markAllNotificationsRead();
    revalidatePath("/", "layout");
    return ok(null);
  } catch (error) {
    return toFailure(error, (e) => logger.error("notifications.read_error", { e: e as Error }));
  }
}
