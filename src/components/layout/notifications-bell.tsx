"use client";

import { formatDistanceToNowStrict } from "date-fns";
import { Bell } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { markNotificationsReadAction } from "@/server/actions/notifications";
import type { BellNotification } from "@/server/services/notifications";

function NotificationText({ item }: { item: BellNotification }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className={cn("text-body-sm", item.read ? "text-fg" : "font-semibold text-fg")}>
        {item.read ? null : <span className="sr-only">Unread: </span>}
        {item.title}
      </span>
      {item.body ? <span className="text-body-sm text-fg-muted">{item.body}</span> : null}
      <span className="text-caption text-fg-muted">
        {formatDistanceToNowStrict(new Date(item.createdAt), { addSuffix: true })}
      </span>
    </span>
  );
}

/**
 * Top bar bell with the latest notifications (task T24). Opening it marks every unread notification as
 * read; the list keeps showing which ones were new until it closes, so nothing changes under the reader.
 */
export function NotificationsBell({ items, unread }: { items: BellNotification[]; unread: number }) {
  const [shown, setShown] = React.useState<BellNotification[] | null>(null);
  const list = shown ?? items;
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  const onOpenChange = (open: boolean) => {
    if (!open) {
      setShown(null);
      return;
    }
    setShown(items);
    // Best effort: if it fails, the dot stays and the next open tries again.
    if (unread > 0) void markNotificationsReadAction();
  };

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        aria-label={label}
        className="relative inline-flex size-10 items-center justify-center rounded-control text-fg-muted hover:bg-surface-muted hover:text-fg"
      >
        <Bell className="size-5" strokeWidth={1.5} aria-hidden="true" />
        {unread > 0 ? (
          <span aria-hidden="true" className="absolute right-2 top-2 size-2 rounded-full bg-primary" />
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-[min(28rem,calc(100dvh-5rem))] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        {list.length === 0 ? (
          <p className="px-3 pb-3 text-body-sm text-fg-muted">
            No notifications yet. Updates about your jobs, applications and emails appear here.
          </p>
        ) : (
          list.map((item) => (
            <DropdownMenuItem
              key={item.id}
              asChild={item.href !== null}
              className="h-auto items-start py-2.5"
            >
              {item.href ? (
                <Link href={item.href}>
                  <NotificationText item={item} />
                </Link>
              ) : (
                <NotificationText item={item} />
              )}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
