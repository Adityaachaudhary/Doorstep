"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { disconnectGmailAction } from "@/server/actions/gmail";

export function GmailDisconnectButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  const disconnect = () =>
    startTransition(async () => {
      const result = await disconnectGmailAction();
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      setOpen(false);
      toast(
        result.data.revokedAtGoogle
          ? "Gmail disconnected. Doorstep can no longer send email from this address."
          : "Gmail disconnected here, but Google could not confirm. Remove Doorstep in your Google account under Security, Third-party access.",
        result.data.revokedAtGoogle ? undefined : "error",
      );
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary">Disconnect Gmail</Button>
      </DialogTrigger>
      <DialogContent
        title="Disconnect Gmail?"
        description="Doorstep removes its access at Google and deletes the stored connection. Approved emails that have not been sent will not send until you connect again."
      >
        <div className="flex justify-end gap-3">
          <DialogClose asChild>
            <Button variant="secondary">Keep connected</Button>
          </DialogClose>
          <Button variant="destructive" loading={pending} onClick={disconnect}>
            Disconnect
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
