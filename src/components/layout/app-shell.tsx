import type * as React from "react";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type { SessionUser } from "@/server/services/auth";
import type { BellNotification } from "@/server/services/notifications";
import { MobileNav } from "./mobile-nav";
import { NotificationsBell } from "./notifications-bell";
import { SidebarNav } from "./sidebar-nav";
import { UserMenu } from "./user-menu";

/** Signed-in shell (docs/design.md section 5.1): 248 px sidebar, 56 px top bar, content max 1120 px. */
export function AppShell({
  user,
  notifications,
  children,
}: {
  user: SessionUser;
  notifications: BellNotification[];
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-control focus:bg-surface focus:px-4 focus:py-2 focus:text-body-sm focus:font-semibold focus:text-primary"
      >
        Skip to main content
      </a>
      <aside className="fixed inset-y-0 left-0 hidden w-62 flex-col border-r border-line bg-surface p-4 lg:flex">
        <div className="mb-4 px-1">
          <Logo href="/dashboard" />
        </div>
        <div className="min-h-0 flex-1">
          <SidebarNav />
        </div>
      </aside>
      <div className="lg:pl-62">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface px-4">
          <MobileNav />
          {/* The sidebar (and its logo) is hidden below lg, so the mark moves into the top bar. */}
          <Logo href="/dashboard" className="lg:hidden" />
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <NotificationsBell items={notifications} />
            <UserMenu name={user.fullName} email={user.email} />
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1120px] px-4 py-6 outline-none sm:px-6"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
