import type { Metadata } from "next";
import { format } from "date-fns";
import { Notice } from "@/components/features/notice";
import { DeleteAccountButton, NameForm, PasswordForm } from "@/components/features/settings/account-forms";
import { FollowupsToggle } from "@/components/features/settings/followups-toggle";
import { DigestToggle } from "@/components/features/settings/digest-toggle";
import { WritingSettings } from "@/components/features/settings/writing-settings";
import { GmailDisconnectButton } from "@/components/features/settings/gmail-disconnect";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { ThemeSelect } from "@/components/ui/theme-toggle";
import { GMAIL_RESULTS, parseGmailResult } from "@/lib/gmail/connect-state";
import { isGmailConfigured } from "@/lib/gmail/oauth";
import { cn } from "@/lib/utils";
import { getAccountInfo } from "@/server/services/account";
import { requireUser } from "@/server/services/auth";
import { getGmailConnection } from "@/server/services/gmail";
import { getFollowupsEnabled } from "@/server/services/outreach";
import { getDigestEnabled } from "@/server/services/digest-settings";
import { getAttachResume, listWritingRules } from "@/server/services/writing-rules";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const user = await requireUser();
  const result = parseGmailResult((await searchParams).gmail);
  const [gmail, gmailReady, account, followupsEnabled, attachResume, rules, digestEnabled] =
    await Promise.all([
      getGmailConnection(user.id),
      isGmailConfigured(),
      getAccountInfo(),
      getFollowupsEnabled(user.id),
      getAttachResume(user.id),
      listWritingRules(user.id).catch(() => []),
      getDigestEnabled(user.id),
    ]);
  return (
    <>
      <PageHeader title="Settings" />
      <div className="flex flex-col gap-6">
        <Panel>
          <PanelHeader title="Account" />
          <div className="flex flex-col gap-6">
            <dl className="grid gap-3 text-body-sm sm:grid-cols-[160px_1fr]">
              <dt className="text-fg-muted">Email</dt>
              <dd>{user.email}</dd>
            </dl>
            <NameForm fullName={user.fullName} />
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Password" />
          {account.hasPassword ? (
            <PasswordForm />
          ) : (
            <p className="text-body-sm text-fg-muted">
              You sign in with Google, so there is no Doorstep password. Manage your sign-in in your Google
              account.
            </p>
          )}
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
        <Panel>
          <PanelHeader title="Follow-ups" />
          <FollowupsToggle enabled={followupsEnabled} />
        </Panel>
        <Panel>
          <PanelHeader title="Writing" />
          <WritingSettings attachResume={attachResume} rules={rules} />
        </Panel>
        <Panel>
          <PanelHeader title="Email from Doorstep" />
          <DigestToggle enabled={digestEnabled} />
        </Panel>
        <Panel>
          <PanelHeader title="Your data" />
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <h3 className="text-body font-semibold">Export my data</h3>
              <p className="max-w-prose text-body-sm text-fg-muted">
                Download everything Doorstep holds about you as a JSON file: your profile, preferences,
                resumes, LinkedIn data, matches, applications, emails and notifications, with links to your
                stored files that work for 24 hours.
              </p>
              <div>
                <a
                  href="/api/account/export"
                  download
                  className={cn(buttonVariants({ variant: "secondary" }))}
                >
                  Download my data
                </a>
              </div>
            </div>
            <div className="flex flex-col gap-3 border-t border-line pt-6">
              <h3 className="text-body font-semibold">Delete account</h3>
              <p className="max-w-prose text-body-sm text-fg-muted">
                Deletes your account, your data and your stored files for good, cancels any paid subscription
                and removes Doorstep&apos;s access to your Gmail.
              </p>
              <div>
                <DeleteAccountButton hasSubscription={account.hasSubscription} />
              </div>
            </div>
          </div>
        </Panel>
      </div>
    </>
  );
}
