import "server-only";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";

/** Notification preferences (task T42): the daily digest switch. On unless the user turned it off. */
export async function getDigestEnabled(userId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("notification_preferences")
    .select("digest_enabled")
    .eq("user_id", userId)
    .maybeSingle();
  return (data as { digest_enabled?: boolean } | null)?.digest_enabled ?? true;
}

export async function setDigestEnabled(userId: string, enabled: boolean): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notification_preferences")
    .update({ digest_enabled: enabled })
    .eq("user_id", userId)
    .select("user_id");
  if (error) {
    logger.error("notifications.digest_setting_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your setting could not be saved. Try again in a moment.");
  }
  if (!data || data.length === 0) {
    throw new AppError("CONFLICT", "Finish setting up your profile first, then change this setting.");
  }
}
