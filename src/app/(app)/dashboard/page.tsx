import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LocalTime } from "@/components/ui/local-time";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { StatGroup } from "@/components/ui/stat-group";
import type { ActivityEvent } from "@/lib/dashboard/activity";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { getDashboardData, type RecentItem } from "@/server/services/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

function RecentList({ items, base }: { items: RecentItem[]; base: "/outreach/" | "/applications/" }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => (
        <li key={item.id}>
          <Link
            href={base + item.id}
            className="flex items-center justify-between gap-3 py-2.5 hover:bg-surface-muted"
          >
            <span className="min-w-0">
              <span className="block truncate text-body-sm font-semibold">{item.title}</span>
              <span className="block truncate text-caption text-fg-muted">
                {item.company ? `${item.company}, ` : ""}
                updated <LocalTime value={item.at} />
              </span>
            </span>
            <StatusBadge status={item.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ActivityList({ events }: { events: ActivityEvent[] }) {
  return (
    <ol className="divide-y divide-line">
      {events.map((e) => (
        <li key={e.key}>
          <Link href={e.href} className="flex flex-col gap-0.5 py-2.5 hover:bg-surface-muted">
            <span className={cn("text-body-sm font-semibold", e.tone === "danger" && "text-danger")}>
              {e.label}
            </span>
            <span className="text-body-sm text-fg-muted">
              {[e.title, e.company].filter(Boolean).join(", ")}
            </span>
            <span className="text-caption text-fg-muted">
              <LocalTime value={e.at} />
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

const viewAll = (href: string) => (
  <Link href={href} className="text-body-sm text-primary underline underline-offset-4">
    View all
  </Link>
);

export default async function DashboardPage() {
  const user = await requireUser();
  const data = await getDashboardData(user.id);
  const setupDone = data.onboarding.done;

  return (
    <>
      <PageHeader title="Dashboard" description="Everything you have done for each job, in two categories." />

      {!setupDone ? (
        <Panel className="mb-6">
          <h2 className="text-h3">Finish setting up</h2>
          <p className="mt-1 text-body-sm text-fg-muted">Still to do:</p>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-body-sm">
            {data.onboarding.missing.map((item) => (
              <li key={item.step}>
                <Link href={item.href} className="text-primary underline underline-offset-4">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/onboarding" className={cn(buttonVariants({ size: "md" }), "mt-4")}>
            Continue setup
          </Link>
        </Panel>
      ) : null}

      <div className="flex flex-col gap-6">
        {data.outreachTotal === 0 ? (
          <EmptyState
            title="No outreach yet"
            description="Open an Outreach job and choose Write email to create your first draft. You approve every email before it is sent from your Gmail."
            action={
              <Link href="/jobs?category=outreach" className={buttonVariants()}>
                Browse Outreach jobs
              </Link>
            }
          />
        ) : (
          <Panel>
            <PanelHeader title="Outreach" action={viewAll("/outreach")} />
            <StatGroup
              items={[
                {
                  label: "Drafts to review",
                  value: data.outreachCounts.draft,
                  href: "/outreach?status=draft",
                },
                { label: "Approved", value: data.outreachCounts.approved, href: "/outreach?status=approved" },
                { label: "Sent", value: data.outreachCounts.sent, href: "/outreach?status=sent" },
                { label: "Failed", value: data.outreachCounts.failed, href: "/outreach?status=failed" },
                { label: "Replied", value: data.replies.replied, href: "/outreach?status=replied" },
              ]}
            />
            {data.replies.sent > 0 ? (
              <p className="mt-4 text-body-sm text-fg-muted">
                <span className="tabular">
                  {Math.round((data.replies.replied / data.replies.sent) * 100)}%
                </span>{" "}
                of your <span className="tabular">{data.replies.sent}</span> first emails got a reply. Counted
                from the replies you mark; Doorstep cannot read your inbox.
              </p>
            ) : null}
            <div className="mt-5 border-t border-line pt-4">
              <RecentList items={data.recentOutreach} base="/outreach/" />
            </div>
          </Panel>
        )}

        {data.applicationTotal === 0 ? (
          <EmptyState
            title="No applications yet"
            description="Open an Apply directly job and choose Prepare application. Doorstep tailors your resume and writes a cover letter for you to review."
            action={
              <Link href="/jobs?category=direct_apply" className={buttonVariants()}>
                Browse Apply directly jobs
              </Link>
            }
          />
        ) : (
          <Panel>
            <PanelHeader title="Applied directly" action={viewAll("/applications")} />
            <StatGroup
              items={[
                {
                  label: "Preparing",
                  value: data.applicationCounts.preparing,
                  href: "/applications?status=preparing",
                },
                {
                  label: "Ready for review",
                  value: data.applicationCounts.ready_for_review,
                  href: "/applications?status=ready_for_review",
                },
                {
                  label: "Approved",
                  value: data.applicationCounts.approved,
                  href: "/applications?status=approved",
                },
                {
                  label: "Applied",
                  value: data.applicationCounts.applied,
                  href: "/applications?status=applied",
                },
              ]}
            />
            <div className="mt-5 border-t border-line pt-4">
              <RecentList items={data.recentApplications} base="/applications/" />
            </div>
          </Panel>
        )}

        {data.activity.length > 0 ? (
          <Panel>
            <PanelHeader title="Recent activity" />
            <ActivityList events={data.activity} />
          </Panel>
        ) : null}

        {data.matchCount === 0 && setupDone ? (
          <EmptyState
            title="No jobs yet"
            description="Your first job search runs after setup. Broaden your roles or locations if nothing appears."
            action={
              <Link href="/jobs" className={cn(buttonVariants({ variant: "secondary" }))}>
                Open jobs
              </Link>
            }
          />
        ) : null}
      </div>
    </>
  );
}
