"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { markOutreachBouncedAction, markOutreachRepliedAction } from "@/server/actions/outreach";

/**
 * "Mark as replied" and "Mark as bounced" on a sent email (T39). Doorstep can only send through Gmail, not read
 * the inbox, so the user tells it. Either one stops the follow-ups in this thread. A bounce also puts the
 * address on the do-not-email list, so the user confirms it.
 */
export function ThreadMarks({ id }: { id: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();
  const [open, setOpen] = React.useState(false);

  const mark = (kind: "replied" | "bounced") =>
    startTransition(async () => {
      const result =
        kind === "replied" ? await markOutreachRepliedAction(id) : await markOutreachBouncedAction(id);
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      setOpen(false);
      toast(
        kind === "replied"
          ? "Marked as replied. No more follow-ups go to this person."
          : "Marked as bounced. Doorstep will not email this address again.",
      );
      router.refresh();
    });

  return (
    <div className="mt-4 flex flex-wrap gap-3">
      <Button variant="secondary" loading={pending} onClick={() => mark("replied")}>
        Mark as replied
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="secondary">Mark as bounced</Button>
        </DialogTrigger>
        <DialogContent
          title="Did this email bounce?"
          description="Mark it only if Gmail told you the address does not exist or could not be reached. Doorstep will never email this address again, cancels follow-ups in this thread and looks for another contact at the company."
        >
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button variant="secondary">Not now</Button>
            </DialogClose>
            <Button loading={pending} onClick={() => mark("bounced")}>
              It bounced
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
