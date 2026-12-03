"use client";

import { ChevronDown, LogOut } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { logoutAction } from "@/server/actions/auth";

export function UserMenu({ name, email }: { name: string | null; email: string | null }) {
  const formRef = React.useRef<HTMLFormElement>(null);
  const display = name ?? email ?? "Account";
  const initial = display.trim().charAt(0).toUpperCase() || "A";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-10 items-center gap-2 rounded-control px-2 hover:bg-surface-muted">
        <span
          aria-hidden="true"
          className="flex size-7 items-center justify-center rounded-full bg-primary text-body-sm font-semibold text-on-primary"
        >
          {initial}
        </span>
        <span className="hidden max-w-40 truncate text-body-sm font-semibold sm:inline">{display}</span>
        <ChevronDown className="size-4 text-fg-muted" strokeWidth={1.5} aria-hidden="true" />
        <span className="sr-only">Open account menu</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>{email ?? display}</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <Link href="/settings">Settings</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/billing">Billing</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => formRef.current?.requestSubmit()}>
          <LogOut className="size-4" strokeWidth={1.5} aria-hidden="true" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
      <form ref={formRef} action={logoutAction} className="hidden" />
    </DropdownMenu>
  );
}
