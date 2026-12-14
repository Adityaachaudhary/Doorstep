"use client";

import { SlidersHorizontal } from "lucide-react";
import type * as React from "react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";

/** Below the large breakpoint the filters open in a drawer, so the jobs come first on small screens. */
export function MobileFilters({ activeCount, children }: { activeCount: number; children: React.ReactNode }) {
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button variant="secondary" className="lg:hidden">
          <SlidersHorizontal className="size-4" strokeWidth={1.5} aria-hidden="true" />
          {activeCount > 0 ? `Filters (${activeCount})` : "Filters"}
        </Button>
      </DrawerTrigger>
      <DrawerContent title="Filters" side="left">
        {children}
      </DrawerContent>
    </Drawer>
  );
}
