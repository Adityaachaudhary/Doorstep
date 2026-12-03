"use client";

import { Bell } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** TODO(T24): load notifications from the notifications table and show unread state. */
export function NotificationsBell() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Notifications"
        className="inline-flex size-10 items-center justify-center rounded-control text-fg-muted hover:bg-surface-muted hover:text-fg"
      >
        <Bell className="size-5" strokeWidth={1.5} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        <p className="px-3 pb-3 text-body-sm text-fg-muted">No new notifications.</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
