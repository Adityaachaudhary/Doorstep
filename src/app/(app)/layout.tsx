import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { SetupNotice } from "@/components/features/setup-notice";
import { isSupabaseConfigured } from "@/config/env";
import { getCurrentUser } from "@/server/services/auth";

// Every page in this group depends on the signed-in user, so never prerender it.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return <AppShell user={user}>{children}</AppShell>;
}
