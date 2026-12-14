import type { Metadata } from "next";
import Link from "next/link";
import { formatDistanceToNowStrict } from "date-fns";
import { STATUS_BADGES, StatusBadge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { APPLICATION_STATUS_FILTERS, parseStatusFilter } from "@/lib/applications/review";
import { cn } from "@/lib/utils";
import { listApplications } from "@/server/services/applications";
import { requireUser } from "@/server/services/auth";

export const metadata: Metadata = { title: "Applications" };

const NEXT_STEP: Record<string, string> = {
  preparing: "Preparing documents",
  ready_for_review: "Review and approve",
  approved: "Apply on the job site",
  applied: "Done",
  failed: "Try again",
  cancelled: "Cancelled",
};

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requireUser();
  const status = parseStatusFilter((await searchParams).status);
  const { items, counts } = await listApplications(status);

  const filters = [
    { key: null, label: "All", count: counts.all },
    ...APPLICATION_STATUS_FILTERS.map((s) => ({
      key: s,
      label: STATUS_BADGES[s]?.label ?? s,
      count: counts[s],
    })),
  ];

  return (
    <>
      <PageHeader
        title="Applications"
        description="Jobs where you apply directly, with documents prepared by Doorstep. You apply on the employer's site yourself."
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
                href={f.key ? `/applications?status=${f.key}` : "/applications"}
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
          title="No applications yet"
          description="Open an Apply directly job and choose Prepare application."
          action={
            <Link href="/jobs?category=direct_apply" className={cn(buttonVariants({ variant: "secondary" }))}>
              Browse Apply directly jobs
            </Link>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No applications with this status"
          description="Choose another status to see your other applications."
          action={
            <Link href="/applications" className={cn(buttonVariants({ variant: "secondary" }))}>
              Show all
            </Link>
          }
        />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Job</TH>
              <TH>Status</TH>
              <TH>Next step</TH>
              <TH>Updated</TH>
            </TR>
          </THead>
          <TBody>
            {items.map((item) => (
              <TR key={item.id}>
                <TD>
                  <Link href={`/applications/${item.id}`} className="font-semibold hover:underline">
                    {item.title}
                  </Link>
                  <span className="block text-caption text-fg-muted">{item.company}</span>
                </TD>
                <TD>
                  <StatusBadge status={item.status} />
                </TD>
                <TD className="text-fg-muted">{NEXT_STEP[item.status] ?? ""}</TD>
                <TD className="text-fg-muted">
                  {formatDistanceToNowStrict(new Date(item.updatedAt), { addSuffix: true })}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
