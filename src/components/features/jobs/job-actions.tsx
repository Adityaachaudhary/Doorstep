"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { JobAction } from "@/lib/jobs/detail";
import { prepareApplicationAction } from "@/server/actions/applications";
import { createOutreachDraftAction } from "@/server/actions/outreach";

const linkClass = "text-primary underline underline-offset-4";

/**
 * The action area on a job (docs/appflow.md section 8). "Prepare application" starts the preparation (T18)
 * and opens the application; "Write email" drafts an email to the picked contact (T21) and opens it.
 */
export function JobActions({ jobId, action }: { jobId: string; action: JobAction }) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  const writeEmail = () =>
    startTransition(async () => {
      const result = await createOutreachDraftAction(jobId);
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      router.push(`/outreach/${result.data.id}`);
    });

  const prepare = () =>
    startTransition(async () => {
      const result = await prepareApplicationAction(jobId);
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      toast("Preparing your application. This takes about a minute.");
      router.push(`/applications/${result.data.id}`);
    });

  switch (action.kind) {
    case "view_draft":
      return (
        <p>
          You already started an email for this job.{" "}
          <Link href={action.href} className={linkClass}>
            View draft
          </Link>
        </p>
      );
    case "view_application":
      return (
        <p>
          You already prepared an application for this job.{" "}
          <Link href={action.href} className={linkClass}>
            View application
          </Link>
        </p>
      );
    case "inactive":
      return <p className="text-fg-muted">This job is no longer listed, so it cannot be acted on.</p>;
    case "checking":
      return (
        <p className="text-fg-muted">
          Checking for a contact at this company. This usually takes a few minutes.
        </p>
      );
    case "limit":
      return (
        <div className="flex flex-wrap items-center gap-4">
          <Button disabled>{action.button}</Button>
          <p className="text-body-sm text-fg-muted">
            {action.message}{" "}
            <Link href="/billing" className={linkClass}>
              See plans
            </Link>
          </p>
        </div>
      );
    case "write_email":
      return (
        <div className="flex flex-wrap items-center gap-4">
          <Button loading={pending} onClick={writeEmail}>
            Write email
          </Button>
          <p className="flex flex-wrap items-center gap-2 text-body-sm text-fg-muted">
            <span>
              Contact: {action.contact.fullName ?? "Hiring contact"}
              {action.contact.title ? `, ${action.contact.title}` : ""}
            </span>
            <Badge tone="success">Verified</Badge>
          </p>
        </div>
      );
    case "no_contact":
      return (
        <p className="text-fg-muted">
          The verified contact for this company is not available right now. Check back later.
        </p>
      );
    case "prepare_application":
      return (
        <div className="flex flex-wrap items-center gap-4">
          <Button loading={pending} onClick={prepare}>
            Prepare application
          </Button>
          <p className="text-body-sm text-fg-muted">No contact found for this company.</p>
        </div>
      );
  }
}
