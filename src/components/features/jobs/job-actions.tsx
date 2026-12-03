"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { createOutreachDraftAction, prepareApplicationAction } from "@/server/actions/later";

/**
 * The action area on a job (docs/appflow.md section 8). The buttons call the real server actions, which
 * return NOT_BUILT until tasks T18 and T21 replace them. Their signatures stay the same.
 */
export function JobActions({
  jobId,
  route,
}: {
  jobId: string;
  route: "outreach" | "direct_apply" | "pending";
}) {
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();

  if (route === "pending") {
    return (
      <p className="text-body-sm text-fg-muted">Checking for a contact. This usually takes a few minutes.</p>
    );
  }

  const run = (action: () => Promise<{ ok: boolean; error?: { message: string } }>) =>
    startTransition(async () => {
      const result = await action();
      if (!result.ok) toast(result.error?.message ?? "Something went wrong.", "error");
    });

  return route === "outreach" ? (
    <Button loading={pending} onClick={() => run(() => createOutreachDraftAction(jobId))}>
      Write email
    </Button>
  ) : (
    <Button loading={pending} onClick={() => run(() => prepareApplicationAction(jobId))}>
      Prepare application
    </Button>
  );
}
