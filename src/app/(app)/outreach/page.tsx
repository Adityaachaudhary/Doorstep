import type { Metadata } from "next";
import Link from "next/link";
import { formatDistanceToNowStrict } from "date-fns";
import { STATUS_BADGES, StatusBadge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LocalTime } from "@/components/ui/local-time";
import { PageHeader } from "@/components/ui/page-header";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { OUTREACH_STATUS_FILTERS, parseOutreachFilter } from "@/lib/outreach/draft";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { listOutreach, type OutreachListItem } from "@/server/services/outreach";

export const metadata: Metadata = { title: "Outreach" };

function When({ item }: { item: OutreachListItem }) {
  if (item.status === "sent" && item.sentAt) {
    return (
      <>
        Sent <LocalTime value={item.sentAt} />
      </>
    );
  }
  if (item.status === "approved" && item.scheduledFor) {
    return (
      <>
        Sends <LocalTime value={item.scheduledFor} />
      </>
    );
  }
  return <>Updated {formatDistanceToNowStrict(new Date(item.updatedAt), { addSuffix: true })}</>;
}

export default async function OutreachPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireUser();
  const status = parseOutreachFilter((await searchParams).status);
  const { items, counts } = await listOutreach(status);
  const filters = [
    { key: null, label: "All", count: counts.all },
    ...OUTREACH_STATUS_FILTERS.map((s) => ({
      key: s,
      label: STATUS_BADGES[s]?.label ?? s,
      count: counts[s],
    })),
    { key: "replied", label: "Replied", count: counts.replied },
  ];

  return (
    <>
      <PageHeader
        title="Outreach"
        description="Emails to people at companies hiring for your roles. Each one sends only after you approve it."
      />
      {counts.all > 0 ? (
        <nav
          aria-label="Filter by status"
          className="mb-6 flex flex-wrap gap-x-6 gap-y-2 border-b border-line"
        >
          {filters.map((f) => {
            const active = f.key === status;
            return (
              <Link
                key={f.key ?? "all"}
                href={f.key ? `/outreach?status=${f.key}` : "/outreach"}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px flex h-10 items-center gap-1.5 border-b-2 text-body-sm font-semibold",
                  active ? "border-primary text-fg" : "border-transparent text-fg-muted hover:text-fg",
                )}
              >
                {f.label}
                <span className="tabular font-normal text-fg-muted">{f.count}</span>
              </Link>
            );
          })}
        </nav>
      ) : null}

      {counts.all === 0 ? (
        <EmptyState
          title="No emails yet"
          description="Open an Outreach job and choose Write email."
          action={
            <Link href="/jobs?category=outreach" className={cn(buttonVariants({ variant: "secondary" }))}>
              Browse Outreach jobs
            </Link>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No emails with this status"
          description="Choose another status to see your other emails."
          action={
            <Link href="/outreach" className={cn(buttonVariants({ variant: "secondary" }))}>
              Show all
            </Link>
          }
        />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Email</TH>
              <TH>To</TH>
              <TH>Status</TH>
              <TH>When</TH>
            </TR>
          </THead>
          <TBody>
            {items.map((item) => (
              <TR key={item.id}>
                <TD>
                  <Link href={`/outreach/${item.id}`} className="font-semibold hover:underline">
                    {item.subject}
                  </Link>
                  <span className="block text-caption text-fg-muted">
                    {[
                      item.followupStep > 0 ? `Follow-up ${item.followupStep}` : null,
                      item.jobTitle,
                      item.company,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </TD>
                <TD>{item.contactName || "Hiring contact"}</TD>
                <TD>
                  <StatusBadge status={item.replied ? "replied" : item.bounced ? "bounced" : item.status} />
                </TD>
                <TD className="text-fg-muted">
                  <When item={item} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
