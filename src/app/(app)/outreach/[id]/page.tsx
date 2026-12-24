import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DraftEditor } from "@/components/features/outreach/draft-editor";
import { SaveRule } from "@/components/features/outreach/save-rule";
import { RetrySendButton } from "@/components/features/outreach/retry-send-button";
import { ThreadMarks } from "@/components/features/outreach/thread-marks";
import { LocalTime } from "@/components/ui/local-time";
import { Panel } from "@/components/ui/panel";
import { canRetrySend, sendFailureMessage } from "@/lib/outreach/send";
import { requireUser } from "@/server/services/auth";
import { getOutreachDraft } from "@/server/services/outreach";

export const metadata: Metadata = { title: "Email draft" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OutreachDraftPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const draft = await getOutreachDraft(user.id, id);
  if (!draft) notFound();

  return (
    <>
      <Link href="/outreach" className="text-body-sm text-primary underline underline-offset-4">
        Back to outreach
      </Link>
      <div className="mt-3 mb-6">
        <h1 className="text-h1">{draft.subject}</h1>
        <p className="mt-1 text-body-sm text-fg-muted">
          {draft.followupStep > 0 && draft.parentId ? (
            <>
              Follow-up {draft.followupStep} to{" "}
              <Link href={`/outreach/${draft.parentId}`} className="underline underline-offset-4">
                your first email
              </Link>
              ,{" "}
            </>
          ) : null}
          For{" "}
          {draft.job.id ? (
            <Link href={`/jobs/${draft.job.id}`} className="underline underline-offset-4">
              {[draft.job.title, draft.job.company].filter(Boolean).join(", ")}
            </Link>
          ) : (
            <>{draft.job.company || "a company"}, no job posted</>
          )}
        </p>
        {draft.lead ? (
          <p className="mt-1 text-body-sm text-fg-muted">
            Why this company: {draft.lead.signal}.{" "}
            <a
              href={draft.lead.sourceUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="underline underline-offset-4"
            >
              Source
            </a>
          </p>
        ) : null}
      </div>

      {draft.status === "sent" && draft.sentAt ? (
        <Panel className="mb-6">
          <p className="font-semibold">
            Sent <LocalTime value={draft.sentAt} />
          </p>
          {draft.repliedAt ? (
            <p className="mt-1 text-body-sm text-fg-muted">
              You marked a reply <LocalTime value={draft.repliedAt} />. No follow-ups go to this person.
            </p>
          ) : draft.bouncedAt ? (
            <p className="mt-1 text-body-sm text-fg-muted">
              You marked this email as bounced <LocalTime value={draft.bouncedAt} />. Doorstep will not email
              this address again.
            </p>
          ) : (
            <>
              <p className="mt-1 text-body-sm text-fg-muted">
                Doorstep cannot read your inbox. If they replied, or Gmail says the email bounced, mark it
                here so no follow-up is written.
              </p>
              <ThreadMarks id={draft.id} />
            </>
          )}
        </Panel>
      ) : null}
      {draft.status === "sending" ? (
        <Panel className="mb-6">
          <p className="font-semibold">Sending now</p>
        </Panel>
      ) : null}
      {draft.status === "failed" ? (
        <Panel className="mb-6">
          <p className="font-semibold">
            {draft.errorCode === "send_unknown"
              ? "This email may not have been sent"
              : "This email was not sent"}
          </p>
          <p className="mt-1 text-body-sm text-fg-muted">{sendFailureMessage(draft.errorCode)}</p>
          {canRetrySend(draft.errorCode) ? (
            <RetrySendButton id={draft.id} unknownOutcome={draft.errorCode === "send_unknown"} />
          ) : null}
        </Panel>
      ) : null}
      {draft.status === "cancelled" ? (
        <Panel className="mb-6">
          <p className="font-semibold">
            {draft.errorCode === "recipient_opted_out"
              ? "The recipient asked not to be contacted through Doorstep. This email will not be sent."
              : draft.errorCode === "thread_replied"
                ? "You marked a reply in this thread, so this follow-up will not be sent."
                : draft.errorCode === "recipient_bounced" || draft.errorCode === "thread_closed"
                  ? "This thread is closed, so this follow-up will not be sent."
                  : "You skipped this email. It will not be sent."}
          </p>
        </Panel>
      ) : null}

      <div className="max-w-180">
        <DraftEditor
          id={draft.id}
          status={draft.status}
          subject={draft.subject}
          body={draft.body}
          scheduledFor={draft.scheduledFor}
          flags={draft.flags}
          contact={{ ...draft.contact, company: draft.job.company }}
          gmail={draft.gmail}
          sending={draft.sending}
          attachResume={draft.attachResume}
        />
        {draft.status === "draft" ? <SaveRule /> : null}
      </div>
    </>
  );
}
