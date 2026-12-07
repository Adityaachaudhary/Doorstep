import type { Metadata } from "next";
import Link from "next/link";
import { formatDistanceToNowStrict } from "date-fns";
import { StatusBadge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { StatGroup } from "@/components/ui/stat-group";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { getDashboardData, type DashboardData } from "@/server/services/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

function RecentList({ items, empty }: { items: DashboardData["recentOutreach"]; empty: string }) {
  if (items.length === 0) return <p className="text-body-sm text-fg-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => (
        <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-body-sm font-semibold">{item.title}</p>
            <p className="truncate text-caption text-fg-muted">
              {item.company}
              {item.company ? ", " : ""}
              {formatDistanceToNowStrict(new Date(item.created_at), { addSuffix: true })}
            </p>
          </div>
          <StatusBadge status={item.status} />
        </li>
      ))}
    </ul>
  );
}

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
        <Panel>
          <PanelHeader
            title="Outreach"
            action={
              <Link href="/outreach" className="text-body-sm text-primary underline underline-offset-4">
                View all
              </Link>
            }
          />
          <StatGroup
            items={[
              { label: "Drafts to review", value: data.outreachCounts.draft, href: "/outreach?status=draft" },
              { label: "Approved", value: data.outreachCounts.approved, href: "/outreach?status=approved" },
              { label: "Sent", value: data.outreachCounts.sent, href: "/outreach?status=sent" },
              { label: "Failed", value: data.outreachCounts.failed, href: "/outreach?status=failed" },
            ]}
          />
          <div className="mt-5 border-t border-line pt-4">
            <RecentList
              items={data.recentOutreach}
              empty="No outreach yet. Open an Outreach job and choose Write email."
            />
          </div>
        </Panel>

        <Panel>
          <PanelHeader
            title="Applied directly"
            action={
              <Link href="/applications" className="text-body-sm text-primary underline underline-offset-4">
                View all
              </Link>
            }
          />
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
            <RecentList
              items={data.recentApplications}
              empty="No applications yet. Open an Apply directly job and choose Prepare application."
            />
          </div>
        </Panel>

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
