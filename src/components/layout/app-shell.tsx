import type * as React from "react";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type { SessionUser } from "@/server/services/auth";
import { MobileNav } from "./mobile-nav";
import { NotificationsBell } from "./notifications-bell";
import { SidebarNav } from "./sidebar-nav";
import { UserMenu } from "./user-menu";

/** Signed-in shell (docs/design.md section 5.1): 248 px sidebar, 56 px top bar, content max 1120 px. */
export function AppShell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 hidden w-62 flex-col border-r border-line bg-surface p-4 lg:flex">
        <div className="mb-4 px-1">
          <Logo href="/dashboard" />
        </div>
        <div className="min-h-0 flex-1">
          <SidebarNav />
        </div>
      </aside>
      <div className="lg:pl-62">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-surface px-4">
          <MobileNav />
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <NotificationsBell />
            <UserMenu name={user.fullName} email={user.email} />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
