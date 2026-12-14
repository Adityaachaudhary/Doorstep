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

export interface BellData {
  items: BellNotification[];
  /** All unread notifications, not only the ones shown. */
  unread: number;
}

/**
 * Most recent notifications and the unread count for the signed-in user (RLS limits rows to their own).
 * The shell renders on every page, so a failed query shows an empty bell instead of breaking the page.
 */
export async function listRecentNotifications(): Promise<BellData> {
  const supabase = await createClient();
  const [list, unread] = await Promise.all([
    supabase
      .from("notifications")
      .select("id,title,body,link,read_at,created_at")
      .order("created_at", { ascending: false })
      .limit(NOTIFICATIONS.bellLimit),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
  ]);
  if (list.error || unread.error) {
    logger.warn("notifications.list_failed", { code: (list.error ?? unread.error)?.code });
    return { items: [], unread: 0 };
  }
  return {
    items: ((list.data ?? []) as NotificationRow[]).map(toBellNotification),
    unread: unread.count ?? 0,
  };
}

/** Marks every unread notification of the signed-in user as read. RLS allows only `read_at` on own rows. */
export async function markAllNotificationsRead(): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
  if (error) {
    logger.warn("notifications.mark_read_failed", { code: error.code });
    throw new Error("mark_read_failed");
  }
}
