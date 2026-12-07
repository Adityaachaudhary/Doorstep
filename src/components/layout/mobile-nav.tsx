"use client";

import { Menu } from "lucide-react";
import * as React from "react";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { SidebarNav } from "./sidebar-nav";

/** Drawer navigation below the lg breakpoint (docs/design.md section 5.1). */
export function MobileNav() {
  const [open, setOpen] = React.useState(false);
  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger
        aria-label="Open menu"
        className="inline-flex size-10 items-center justify-center rounded-control text-fg-muted hover:bg-surface-muted hover:text-fg lg:hidden"
      >
        <Menu className="size-5" strokeWidth={1.5} aria-hidden="true" />
      </DrawerTrigger>
      <DrawerContent side="left" title="Menu" className="w-[min(18rem,calc(100vw-2rem))]">
        <SidebarNav onNavigate={() => setOpen(false)} />
      </DrawerContent>
    </Drawer>
  );
}
