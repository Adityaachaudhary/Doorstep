import type { Metadata } from "next";
import { PlannedScreen } from "@/components/features/planned-screen";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { ThemeSelect } from "@/components/ui/theme-toggle";
import { requireUser } from "@/server/services/auth";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Settings" />
      <div className="flex flex-col gap-6">
        <Panel>
          <PanelHeader title="Account" />
          <dl className="grid gap-3 text-body-sm sm:grid-cols-[160px_1fr]">
            <dt className="text-fg-muted">Name</dt>
            <dd>{user.fullName ?? "Not set"}</dd>
            <dt className="text-fg-muted">Email</dt>
            <dd>{user.email}</dd>
          </dl>
        </Panel>
        <Panel>
          <PanelHeader title="Appearance" />
          <ThemeSelect />
        </Panel>
        <PlannedScreen
          title="Gmail"
          taskId="T20"
          description="Connect Gmail so approved emails send from your own address."
        />
        <PlannedScreen
          title="Your data"
          taskId="T26"
          description="Export your data or delete your account."
        />
      </div>
    </>
  );
}
