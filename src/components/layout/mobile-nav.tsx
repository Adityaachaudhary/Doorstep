"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Menu, X } from "lucide-react";
import * as React from "react";
import { Logo } from "@/components/ui/logo";
import { SidebarNav } from "./sidebar-nav";

/** Drawer navigation below the lg breakpoint. */
export function MobileNav() {
  const [open, setOpen] = React.useState(false);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger
        aria-label="Open menu"
        className="inline-flex size-10 items-center justify-center rounded-control text-fg-muted hover:bg-surface-muted hover:text-fg lg:hidden"
      >
        <Menu className="size-5" strokeWidth={1.5} aria-hidden="true" />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-overlay" />
        <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-72 flex-col rounded-r-overlay border-r border-line bg-surface p-4">
          <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Main navigation</DialogPrimitive.Description>
          <div className="mb-4 flex items-center justify-between">
            <Logo href="/dashboard" />
            <DialogPrimitive.Close
              aria-label="Close menu"
              className="rounded-control p-1 text-fg-muted hover:bg-surface-muted"
            >
              <X className="size-5" strokeWidth={1.5} aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1">
            <SidebarNav onNavigate={() => setOpen(false)} />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
