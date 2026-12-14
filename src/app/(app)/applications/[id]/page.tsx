import type { Metadata } from "next";
import { format } from "date-fns";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  CancelApplicationButton,
  DownloadButtons,
  MarkAppliedButton,
  PreparingPoller,
  RetryApplicationButton,
} from "@/components/features/applications/application-buttons";
import { ReviewForm } from "@/components/features/applications/review-form";
import { StatusBadge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { failureMessage, reviewControls } from "@/lib/applications/review";
import { cn } from "@/lib/utils";
import { getApplicationReview, markApplicationNotificationsRead } from "@/server/services/applications";
import { requireUser } from "@/server/services/auth";

export const metadata: Metadata = { title: "Review application" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ApplicationReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const app = await getApplicationReview(user.id, id);
  if (!app) notFound();
  await markApplicationNotificationsRead(app.id);

  const controls = reviewControls(app.status, app.openFlags);
  const heading = [app.job.title, app.job.company].filter(Boolean).join(", ");

  return (
    <>
      <Link href="/applications" className="text-body-sm text-primary underline underline-offset-4">
        Back to applications
      </Link>
      <div className="mt-3 mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-h1">Review application: {heading}</h1>
          <p className="mt-1 text-body-sm text-fg-muted">
            <Link href={`/jobs/${app.job.id}`} className="underline underline-offset-4">
              View the job
            </Link>
          </p>
        </div>
        <StatusBadge status={app.status} />
      </div>

      {app.status === "preparing" ? (
        <Panel className="flex flex-col gap-4">
          <PreparingPoller />
          <div className="flex items-center gap-3">
            <Spinner label="Preparing" />
            <p className="font-semibold">Preparing your tailored resume and cover letter</p>
          </div>
          <p className="text-body-sm text-fg-muted">
            This usually takes about a minute. You can leave this page; we will notify you when the documents
            are ready.
          </p>
          <div>
            <CancelApplicationButton applicationId={app.id} />
          </div>
        </Panel>
      ) : null}

      {app.status === "failed" ? (
        <Panel className="flex flex-col gap-4">
          <p className="font-semibold">We could not prepare this application</p>
          <p className="text-body-sm">{failureMessage(app.failureReason)}</p>
          <p className="text-body-sm text-fg-muted">
            Nothing was counted against your plan for this attempt. Trying again counts as one tailored
            application.
          </p>
          <div>
            <RetryApplicationButton applicationId={app.id} label="Try again" />
          </div>
        </Panel>
      ) : null}

      {app.status === "cancelled" ? (
        <Panel className="mb-6 flex flex-col gap-4">
          <p className="font-semibold">You cancelled this application</p>
          <p className="text-body-sm text-fg-muted">
            Preparing it again writes new documents and counts as one tailored application.
          </p>
          <div>
            <RetryApplicationButton applicationId={app.id} label="Prepare again" />
          </div>
        </Panel>
      ) : null}

      {controls.canDownload ? (
        <Panel className="mb-6 flex flex-col gap-4">
          {app.status === "applied" ? (
            <p className="font-semibold">
              You marked this as applied
              {app.appliedAt ? ` on ${format(new Date(app.appliedAt), "d MMM yyyy")}` : ""}.
            </p>
          ) : (
            <>
              <p className="font-semibold">Your documents are approved</p>
              <p className="text-body-sm text-fg-muted">
                Download the PDFs, open the job site and apply there yourself. Doorstep does not submit
                applications. Come back and mark the job as applied when you are done.
              </p>
            </>
          )}
          <div className="flex flex-wrap gap-3">
            <DownloadButtons applicationId={app.id} />
            {controls.canOpenSite && app.job.applyUrl ? (
              <a
                href={app.job.applyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "secondary" }))}
              >
                Open job site
              </a>
            ) : null}
            {controls.canMarkApplied ? <MarkAppliedButton applicationId={app.id} /> : null}
          </div>
          {controls.canOpenSite && !app.job.applyUrl ? (
            <p className="text-body-sm text-fg-muted">
              This posting has no link to the employer&apos;s site.
            </p>
          ) : null}
        </Panel>
      ) : null}

      {app.tailored && app.status !== "preparing" && app.status !== "failed" ? (
        <ReviewForm
          applicationId={app.id}
          editable={controls.canEdit}
          tailored={app.tailored}
          original={app.original}
          coverLetter={app.coverLetter}
          flags={app.flags}
          changes={app.changes}
          jobDescription={app.job.description}
        />
      ) : null}

      {controls.canCancel && app.status !== "preparing" ? (
        <div className="mt-6">
          <CancelApplicationButton applicationId={app.id} />
        </div>
      ) : null}
    </>
  );
}
