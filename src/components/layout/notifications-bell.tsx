"use client";

import { formatDistanceToNowStrict } from "date-fns";
import { Bell } from "lucide-react";
import Link from "next/link";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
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

/** Top bar bell with the latest notifications. Marking them as read is wired in task T24. */
export function NotificationsBell({ items }: { items: BellNotification[] }) {
  const unread = items.filter((item) => !item.read).length;
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <DropdownMenu>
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
        {items.length === 0 ? (
          <p className="px-3 pb-3 text-body-sm text-fg-muted">
            No notifications yet. Updates about your jobs, applications and emails appear here.
          </p>
        ) : (
          items.map((item) => (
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
