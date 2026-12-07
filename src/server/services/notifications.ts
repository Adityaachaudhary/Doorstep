import { NOTIFICATIONS } from "@/config/constants";
import { logger } from "@/lib/logger";
import { safeNextPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

export interface BellNotification {
  id: string;
  title: string;
  body: string;
  /** Same-site path only; anything else is dropped so a stored link can never send the user off-site. */
  href: string | null;
  read: boolean;
  createdAt: string;
}

interface NotificationRow {
  id: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export function toBellNotification(row: NotificationRow): BellNotification {
  const href = row.link ? safeNextPath(row.link, "") : "";
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    href: href || null,
    read: row.read_at !== null,
    createdAt: row.created_at,
  };
}

/**
 * Most recent notifications for the signed-in user (RLS limits rows to their own).
 * The shell renders on every page, so a failed query shows an empty bell instead of breaking the page.
 */
export async function listRecentNotifications(): Promise<BellNotification[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id,title,body,link,read_at,created_at")
    .order("created_at", { ascending: false })
    .limit(NOTIFICATIONS.bellLimit);
  if (error) {
    logger.warn("notifications.list_failed", { code: error.code });
    return [];
  }
  return ((data ?? []) as NotificationRow[]).map(toBellNotification);
}
