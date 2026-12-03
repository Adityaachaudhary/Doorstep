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
import { listOutreach } from "@/server/services/jobs";

export const metadata: Metadata = { title: "Outreach" };

export default async function OutreachPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireUser();
  const { status } = await searchParams;
  const all = await listOutreach();
  const items = status ? all.filter((a) => a.status === status) : all;

  return (
    <>
      <PageHeader
        title="Outreach"
        description="Emails to hiring contacts. Nothing is sent until you approve it."
      />
      {items.length === 0 ? (
        <EmptyState
          title="No outreach yet"
          description="Open an Outreach job and choose Write email to create your first draft."
          action={
            <Link href="/jobs?category=outreach" className={cn(buttonVariants({ variant: "secondary" }))}>
              Browse Outreach jobs
            </Link>
          }
        />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Job</TH>
              <TH>Status</TH>
              <TH>Created</TH>
            </TR>
          </THead>
          <TBody>
            {items.map((item) => (
              <TR key={item.id}>
                <TD>
                  <Link href={`/outreach/${item.id}`} className="font-semibold hover:underline">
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
