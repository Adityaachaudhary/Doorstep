import type { Metadata } from "next";
import Link from "next/link";
import { formatDistanceToNowStrict } from "date-fns";
import { StatusBadge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { listApplications } from "@/server/services/jobs";

export const metadata: Metadata = { title: "Applications" };

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requireUser();
  const { status } = await searchParams;
  const all = await listApplications();
  const items = status ? all.filter((a) => a.status === status) : all;

  return (
    <>
      <PageHeader
        title="Applications"
        description="Jobs where you apply directly, with documents prepared by Doorstep."
      />
      {items.length === 0 ? (
        <EmptyState
          title="No applications yet"
          description="Open an Apply directly job and choose Prepare application."
          action={
            <Link href="/jobs?category=direct_apply" className={cn(buttonVariants({ variant: "secondary" }))}>
              Browse Apply directly jobs
            </Link>
          }
        />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Job</TH>
              <TH>Status</TH>
              <TH>Started</TH>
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
                <TD className="text-fg-muted">
                  {formatDistanceToNowStrict(new Date(item.created_at), { addSuffix: true })}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
