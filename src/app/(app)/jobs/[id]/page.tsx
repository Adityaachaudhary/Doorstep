import type { Metadata } from "next";
import { formatDistanceToNowStrict } from "date-fns";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobActions } from "@/components/features/jobs/job-actions";
import { StatusBadge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import { humanize } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { getJobDetail } from "@/server/services/jobs";

export const metadata: Metadata = { title: "Job" };

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const job = await getJobDetail(id);
  if (!job) notFound();

  const meta = [
    job.company_name,
    job.location,
    job.work_mode ? humanize(job.work_mode) : null,
    job.job_type ? humanize(job.job_type) : null,
    job.posted_at
      ? `posted ${formatDistanceToNowStrict(new Date(job.posted_at), { addSuffix: true })}`
      : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      <Link href="/jobs" className="text-body-sm text-primary underline underline-offset-4">
        Back to jobs
      </Link>
      <div className="mt-3 mb-6">
        <h1 className="text-h1">{job.title}</h1>
        <p className="mt-1 text-fg-muted">{meta}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <StatusBadge status={job.route} />
          {job.match ? (
            <span className="tabular text-body-sm text-fg-muted">Match {Math.round(job.match.score)}</span>
          ) : null}
        </div>
      </div>

      <Panel className="mb-6">
        {job.outreachId ? (
          <p>
            You already started an email for this job.{" "}
            <Link href={`/outreach/${job.outreachId}`} className="text-primary underline underline-offset-4">
              View draft
            </Link>
          </p>
        ) : job.applicationId ? (
          <p>
            You already prepared an application for this job.{" "}
            <Link
              href={`/applications/${job.applicationId}`}
              className="text-primary underline underline-offset-4"
            >
              View application
            </Link>
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <JobActions jobId={job.id} route={job.route} />
            {job.route === "outreach" && job.contact ? (
              <p className="text-body-sm text-fg-muted">
                Contact: {job.contact.full_name ?? "Hiring contact"}
                {job.contact.title ? `, ${job.contact.title}` : ""} (verified)
              </p>
            ) : null}
            {job.route === "direct_apply" ? (
              <p className="text-body-sm text-fg-muted">No contact found for this company.</p>
            ) : null}
          </div>
        )}
      </Panel>

      <article className="max-w-[720px]">
        <h2 className="text-h3">Job description</h2>
        {/* Job descriptions are untrusted: render as plain text only. */}
        <p className="mt-3 whitespace-pre-line text-fg">{job.description}</p>
      </article>
    </>
  );
}
