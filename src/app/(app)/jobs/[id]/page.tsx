import type { Metadata } from "next";
import { formatDistanceToNowStrict } from "date-fns";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobActions } from "@/components/features/jobs/job-actions";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { SPONSOR_BADGE, SPONSOR_HINT } from "@/lib/sponsors/badge";
import { Panel } from "@/components/ui/panel";
import { decideJobAction } from "@/lib/jobs/detail";
import { sourceCredit } from "@/lib/jobs/feed";
import { humanize } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { getJobDetail } from "@/server/services/jobs";

export const metadata: Metadata = { title: "Job" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const job = await getJobDetail(user.id, id);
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

  const action = decideJobAction({
    route: job.route,
    isActive: job.is_active,
    outreachId: job.outreachId,
    applicationId: job.applicationId,
    contact: job.contact,
    usage: job.usage,
  });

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
          {job.match?.state === "hidden" ? (
            <span className="text-body-sm text-fg-muted">Hidden from your feed</span>
          ) : null}
          {(() => {
            const credit = sourceCredit(job.source);
            return credit ? (
              <a
                href={credit.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-body-sm text-fg-muted underline underline-offset-4"
              >
                {credit.label}
              </a>
            ) : null;
          })()}
        </div>
        {job.sponsored ? (
          <div className="mt-3 max-w-prose">
            <Badge tone="info">{SPONSOR_BADGE}</Badge>
            <p className="mt-1 text-body-sm text-fg-muted">{SPONSOR_HINT}</p>
          </div>
        ) : null}
      </div>

      <Panel className="mb-6">
        <JobActions jobId={job.id} action={action} />
      </Panel>

      <div className="max-w-180">
        {job.match ? (
          <section className="mb-8">
            <h2 className="text-h3">Why this job matches</h2>
            {job.reasons.length > 0 ? (
              <ul className="mt-3 list-disc space-y-1 pl-5">
                {job.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-fg-muted">It matched the target roles in your profile.</p>
            )}
          </section>
        ) : null}

        <article>
          <h2 className="text-h3">Job description</h2>
          {/* Job descriptions are untrusted: render as plain text only, never as HTML. */}
          <p className="mt-3 whitespace-pre-line text-fg">{job.description}</p>
        </article>
      </div>
    </>
  );
}
