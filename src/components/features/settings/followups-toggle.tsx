"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { setFollowupsEnabledAction } from "@/server/actions/outreach";

/** Settings: follow-up drafts on or off (T39). Drafts only: each follow-up still needs the user's approval. */
export function FollowupsToggle({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [checked, setChecked] = React.useState(enabled);
  const [pending, startTransition] = React.useTransition();

  const change = (next: boolean) => {
    setChecked(next);
    startTransition(async () => {
      const result = await setFollowupsEnabledAction(next);
      if (!result.ok) {
        setChecked(!next);
        toast(result.error.message, "error");
        return;
      }
      toast(next ? "Follow-up drafts are on." : "Follow-up drafts are off.");
      router.refresh();
    });
  };

  return (
    <div className="flex items-start gap-3">
      <Switch
        id="followups-enabled"
        checked={checked}
        disabled={pending}
        onCheckedChange={change}
        aria-describedby="followups-enabled-hint"
        className="mt-0.5"
      />
      <div>
        <label htmlFor="followups-enabled" className="text-body-sm font-semibold">
          Write follow-up drafts
        </label>
        <p id="followups-enabled-hint" className="mt-1 max-w-prose text-body-sm text-fg-muted">
          When nobody replies, Doorstep writes a short follow-up 4 days and again 8 days after your first
          email, in the same Gmail thread. Each one waits for your approval and nothing sends by itself. Mark
          a reply or a bounce on the email to stop them.
        </p>
      </div>
    </div>
  );
}
