"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { retryOutreachAction } from "@/server/actions/outreach";

/**
 * Puts a failed email back to draft so the user can edit and approve it again (appflow.md 10.1). Doorstep
 * never retries by itself. When Gmail may already have sent it, the user confirms they checked first.
 */
export function RetrySendButton({ id, unknownOutcome }: { id: string; unknownOutcome: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();
  const [open, setOpen] = React.useState(false);

  const retry = () =>
    startTransition(async () => {
      const result = await retryOutreachAction(id);
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      setOpen(false);
      toast("Back to draft. Approve it again to send.");
      router.refresh();
    });

  if (!unknownOutcome) {
    return (
      <Button className="mt-4" variant="secondary" loading={pending} onClick={retry}>
        Try again
      </Button>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="mt-4" variant="secondary">
          Try again
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Did you check your Gmail Sent folder?"
        description="Gmail may already have sent this email. If it is in your Sent folder, trying again would send it twice. The email goes back to draft, and nothing is sent until you approve it again."
      >
        <div className="flex justify-end gap-3">
          <DialogClose asChild>
            <Button variant="secondary">Not now</Button>
          </DialogClose>
          <Button loading={pending} onClick={retry}>
            It is not in Sent, try again
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
