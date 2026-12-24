"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { setDigestEnabledAction } from "@/server/actions/digest";

/** Settings: the daily email of new matches (T42). Every digest also has an unsubscribe link. */
export function DigestToggle({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [checked, setChecked] = React.useState(enabled);
  const [pending, startTransition] = React.useTransition();

  const change = (next: boolean) => {
    setChecked(next);
    startTransition(async () => {
      const result = await setDigestEnabledAction(next);
      if (!result.ok) {
        setChecked(!next);
        toast(result.error.message, "error");
        return;
      }
      toast(next ? "The daily digest is on." : "The daily digest is off.");
      router.refresh();
    });
  };

  return (
    <div className="flex items-start gap-3">
      <Switch
        id="digest-enabled"
        checked={checked}
        disabled={pending}
        onCheckedChange={change}
        aria-describedby="digest-enabled-hint"
        className="mt-0.5"
      />
      <div>
        <label htmlFor="digest-enabled" className="text-body-sm font-semibold">
          Email me new matches once a day
        </label>
        <p id="digest-enabled-hint" className="mt-1 max-w-prose text-body-sm text-fg-muted">
          A short email to your account address listing the jobs Doorstep matched since the last one. Sent
          only on days with new matches. It comes from Doorstep, not from your Gmail.
        </p>
      </div>
    </div>
  );
}
