import type { Metadata } from "next";
import { format } from "date-fns";
import { Notice } from "@/components/features/notice";
import { PlannedScreen } from "@/components/features/planned-screen";
import { GmailDisconnectButton } from "@/components/features/settings/gmail-disconnect";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { ThemeSelect } from "@/components/ui/theme-toggle";
import { GMAIL_RESULTS, parseGmailResult } from "@/lib/gmail/connect-state";
import { isGmailConfigured } from "@/lib/gmail/oauth";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { getGmailConnection } from "@/server/services/gmail";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const user = await requireUser();
  const result = parseGmailResult((await searchParams).gmail);
  const [gmail, gmailReady] = await Promise.all([getGmailConnection(user.id), isGmailConfigured()]);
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
        <Panel aria-labelledby="gmail-heading">
          <PanelHeader title="Gmail" />
          <div className="flex flex-col gap-4">
            {result ? (
              <p
                role="status"
                className={cn(
                  "text-body-sm",
                  GMAIL_RESULTS[result].tone === "error" ? "text-danger" : "text-fg",
                )}
              >
                {GMAIL_RESULTS[result].text}
              </p>
            ) : null}
            {gmail ? (
              <>
                <dl className="grid gap-3 text-body-sm sm:grid-cols-[160px_1fr]">
                  <dt className="text-fg-muted">Connected address</dt>
                  <dd>{gmail.googleEmail}</dd>
                  <dt className="text-fg-muted">Connected on</dt>
                  <dd>{format(new Date(gmail.connectedAt), "d MMM yyyy")}</dd>
                  <dt className="text-fg-muted">Permission</dt>
                  <dd>Send email only. Doorstep cannot read your inbox.</dd>
                </dl>
                {gmail.revokedAt ? (
                  <Notice>
                    Google no longer accepts this connection. Connect Gmail again to send approved emails.
                  </Notice>
                ) : null}
                <div className="flex flex-wrap gap-3">
                  {gmail.revokedAt && gmailReady ? (
                    <a href="/api/gmail/connect" className={cn(buttonVariants())}>
                      Connect Gmail again
                    </a>
                  ) : null}
                  <GmailDisconnectButton />
                </div>
              </>
            ) : (
              <>
                <p className="text-body-sm">
                  Connect your Gmail so the emails you approve send from your own address. Doorstep asks
                  Google only for permission to send email. It cannot read, delete or organise your inbox, and
                  it sends nothing until you approve each email.
                </p>
                {gmailReady ? (
                  <div>
                    <a href="/api/gmail/connect" className={cn(buttonVariants())}>
                      Connect Gmail
                    </a>
                  </div>
                ) : (
                  <p className="text-body-sm text-fg-muted">
                    Gmail connection is not set up on this server yet.
                  </p>
                )}
              </>
            )}
          </div>
        </Panel>
        <PlannedScreen
          title="Your data"
          taskId="T26"
          description="Export your data or delete your account."
        />
      </div>
    </>
  );
}
