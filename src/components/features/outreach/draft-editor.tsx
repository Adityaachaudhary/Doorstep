"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field, fieldProps } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { LocalTime } from "@/components/ui/local-time";
import { Panel } from "@/components/ui/panel";
import { useToast } from "@/components/ui/toast";
import { OUTREACH } from "@/config/constants";
import type { ReviewFlags } from "@/lib/applications/review";
import { describeFoundFrom } from "@/lib/contacts/found-from";
import type { ActionResult } from "@/lib/errors";
import {
  OPT_OUT_PREVIEW,
  draftEditsSchema,
  outreachControls,
  wordCount,
  type OutreachStatus,
} from "@/lib/outreach/draft";
import { cn } from "@/lib/utils";
import {
  approveOutreachAction,
  saveOutreachDraftAction,
  skipOutreachAction,
  unapproveOutreachAction,
} from "@/server/actions/outreach";

interface Values {
  subject: string;
  body: string;
}

const describe = (flag: ReviewFlags["items"][number]) =>
  flag.kind === "number"
    ? `The number "${flag.value}" is not in your resume, your LinkedIn data or the job posting.`
    : `"${flag.value}" is not in your resume, your LinkedIn data, the job posting or the contact's details.`;

/** The email draft editor (task T21, appflow.md 10.3, design.md 6.13). */
export function DraftEditor({
  id,
  status,
  subject,
  body,
  scheduledFor,
  flags,
  contact,
  gmail,
  sending,
  attachResume = false,
}: {
  id: string;
  status: OutreachStatus;
  subject: string;
  body: string;
  scheduledFor: string | null;
  flags: ReviewFlags;
  contact: {
    name: string;
    title: string;
    email: string;
    company: string;
    emailStatus: string;
    foundFrom: string | null;
  };
  gmail: { connected: boolean; address: string | null };
  sending: { allowed: boolean; dailyCap: number; planName: string };
  attachResume?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const [formError, setFormError] = React.useState<string | null>(null);
  const controls = outreachControls(status, gmail.connected);

  const defaults = React.useMemo(() => ({ subject, body }), [subject, body]);
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { isDirty },
  } = useForm<Values>({ defaultValues: defaults });
  React.useEffect(() => reset(defaults), [defaults, reset]);
  const words = wordCount(useWatch({ control, name: "body" }) ?? "");

  const act = <T,>(key: string, fn: () => Promise<ActionResult<T>>, done: (data: T) => void) => {
    setBusy(key);
    setFormError(null);
    startTransition(async () => {
      const result = await fn();
      setBusy(null);
      if (!result.ok) {
        if (key === "save") setFormError(result.error.message);
        else toast(result.error.message, "error");
        return;
      }
      done(result.data);
      router.refresh();
    });
  };

  const save = handleSubmit((values) => {
    const parsed = draftEditsSchema.safeParse(values);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Check the email.");
      return;
    }
    act(
      "save",
      () => saveOutreachDraftAction(id, parsed.data),
      () => toast("Draft saved"),
    );
  });

  const approve = () =>
    act(
      "approve",
      () => approveOutreachAction(id),
      () => toast("Approved. It will send at the time shown."),
    );

  const recipient = [contact.name || "Hiring contact", contact.title, contact.company]
    .filter(Boolean)
    .join(", ");

  return (
    <form onSubmit={save} aria-label="Email draft">
      <Panel className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">Email to {recipient}</p>
            {contact.emailStatus === "valid" ? <Badge tone="success">Verified</Badge> : null}
            <StatusBadge status={status} />
          </div>
          <p className="text-body-sm text-fg-muted">To: {contact.email}</p>
          <FoundFrom value={contact.foundFrom} />
          <p className="text-body-sm text-fg-muted">
            From:{" "}
            {gmail.connected && gmail.address ? (
              gmail.address
            ) : (
              <a href="/settings" className="text-primary underline underline-offset-4">
                Connect Gmail in Settings
              </a>
            )}
          </p>
        </div>

        {status === "approved" && scheduledFor ? (
          <p role="status" className="rounded-control border border-line bg-info-soft p-3 text-body-sm">
            Will send on <LocalTime value={scheduledFor} />. You can still edit or cancel it until sending
            starts.
          </p>
        ) : null}

        {flags.items.length > 0 && status === "draft" ? (
          <div className="rounded-control border border-line bg-accent-soft p-3 text-body-sm">
            <p className="font-semibold">Check before approving</p>
            <ul className="mt-1 list-disc pl-5">
              {flags.items.map((flag) => (
                <li key={`${flag.section}-${flag.kind}-${flag.value}`}>{describe(flag)}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <fieldset disabled={!controls.canEdit} className="flex flex-col gap-4">
          <legend className="sr-only">Email</legend>
          <Field id="draft-subject" label="Subject">
            <Input {...fieldProps("draft-subject", {})} {...register("subject")} />
          </Field>
          <Field id="draft-body" label="Body">
            <Textarea
              rows={14}
              className="leading-6"
              {...fieldProps("draft-body", {})}
              {...register("body")}
            />
          </Field>
        </fieldset>
        <p className="text-caption text-fg-muted">
          Suggested draft. Review before sending.{" "}
          <span className={cn("tabular", words > OUTREACH.draftMaxWords && "text-danger")}>
            Word count: {words}
          </span>
          {words > OUTREACH.draftMaxWords ? ` (we suggest ${OUTREACH.draftMaxWords} or fewer)` : null}
        </p>

        <div className="rounded-control border border-line bg-surface-muted p-3 text-body-sm text-fg-muted">
          <p className="text-caption">Added to every email (cannot be removed)</p>
          <p>{OPT_OUT_PREVIEW}</p>
        </div>
        {attachResume ? (
          <p className="text-body-sm text-fg-muted">
            Your resume is attached as a PDF. It is prepared when you approve the email.
          </p>
        ) : null}

        {formError ? (
          <p role="alert" className="text-body-sm text-danger">
            {formError}
          </p>
        ) : null}

        {controls.canEdit && !sending.allowed ? (
          <p className="text-body-sm text-fg-muted">
            Sending email is not included in the {sending.planName} plan. You can still write and save drafts.{" "}
            <a href="/billing" className="text-primary underline underline-offset-4">
              See plans
            </a>
          </p>
        ) : null}
        {controls.canEdit && isDirty ? (
          <p className="text-body-sm text-fg-muted">Save your changes before approving.</p>
        ) : null}

        <div className="flex flex-wrap gap-3">
          {controls.needsGmail ? (
            <a href="/api/gmail/connect" className={cn(buttonVariants())}>
              Connect Gmail
            </a>
          ) : null}
          {controls.canApprove ? (
            <Button
              type="button"
              loading={busy === "approve"}
              disabled={isDirty || pending || !sending.allowed}
              onClick={approve}
            >
              Approve and schedule
            </Button>
          ) : null}
          {controls.canEdit ? (
            <Button
              type="submit"
              variant="secondary"
              loading={busy === "save"}
              disabled={!isDirty || pending}
            >
              Save draft
            </Button>
          ) : null}
          {controls.canUnapprove ? (
            <Button
              type="button"
              variant="secondary"
              loading={busy === "unapprove"}
              disabled={pending}
              onClick={() =>
                act(
                  "unapprove",
                  () => unapproveOutreachAction(id),
                  () => toast("Back to draft"),
                )
              }
            >
              Edit before sending
            </Button>
          ) : null}
          {controls.canSkip || controls.canCancel ? (
            <SkipButton
              label={controls.canSkip ? "Skip" : "Cancel email"}
              pending={busy === "skip"}
              onConfirm={() =>
                act(
                  "skip",
                  () => skipOutreachAction(id),
                  () => toast(controls.canSkip ? "Email skipped" : "Email cancelled"),
                )
              }
            />
          ) : null}
        </div>
      </Panel>
    </form>
  );
}

function SkipButton({
  label,
  pending,
  onConfirm,
}: {
  label: string;
  pending: boolean;
  onConfirm: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost">
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={label === "Skip" ? "Skip this email?" : "Cancel this email?"}
        description="It will not be sent. You can write a new email for this job later, which counts as a new draft."
      >
        <div className="flex justify-end gap-3">
          <DialogClose asChild>
            <Button variant="secondary">Keep it</Button>
          </DialogClose>
          <Button
            variant="destructive"
            loading={pending}
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
          >
            {label}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Where the address came from (T36): a public page as a link, or the finder service by name. */
function FoundFrom({ value }: { value: string | null }) {
  const source = describeFoundFrom(value);
  if (!source) return null;
  return (
    <p className="text-body-sm text-fg-muted">
      Found on:{" "}
      {source.href ? (
        <a
          href={source.href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="text-primary underline underline-offset-4"
        >
          {source.label}
        </a>
      ) : (
        source.label
      )}
    </p>
  );
}
