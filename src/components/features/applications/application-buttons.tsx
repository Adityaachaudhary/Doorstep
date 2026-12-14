"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import type { ActionResult } from "@/lib/errors";
import {
  applicationDownloadsAction,
  cancelApplicationAction,
  markAppliedAction,
  retryApplicationAction,
} from "@/server/actions/applications";

/** Runs an action, shows its error as a toast, and returns the result when it worked. */
function useAction() {
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();
  const run = <T,>(fn: () => Promise<ActionResult<T>>, onOk: (data: T) => void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      onOk(result.data);
    });
  return { pending, run, toast };
}

/** While preparing, the page reloads itself every few seconds until the documents are ready or failed. */
export function PreparingPoller({
  intervalMs = 5000,
  maxMinutes = 15,
}: {
  intervalMs?: number;
  maxMinutes?: number;
}) {
  const router = useRouter();
  React.useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > maxMinutes * 60_000) {
        window.clearInterval(timer);
        return;
      }
      router.refresh();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [router, intervalMs, maxMinutes]);
  return null;
}

export function CancelApplicationButton({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const { pending, run, toast } = useAction();
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost">Cancel application</Button>
      </DialogTrigger>
      <DialogContent
        title="Cancel this application?"
        description="The tailored documents stay here, but you cannot approve them. You can prepare the application again later, which counts as a new tailored application."
      >
        <div className="flex justify-end gap-3">
          <DialogClose asChild>
            <Button variant="secondary">Keep it</Button>
          </DialogClose>
          <Button
            variant="destructive"
            loading={pending}
            onClick={() =>
              run(
                () => cancelApplicationAction(applicationId),
                () => {
                  setOpen(false);
                  toast("Application cancelled");
                  router.refresh();
                },
              )
            }
          >
            Cancel application
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RetryApplicationButton({ applicationId, label }: { applicationId: string; label: string }) {
  const router = useRouter();
  const { pending, run, toast } = useAction();
  return (
    <Button
      loading={pending}
      onClick={() =>
        run(
          () => retryApplicationAction(applicationId),
          (data) => {
            toast("Preparing your application. This takes about a minute.");
            if (data.id === applicationId) router.refresh();
            else router.push(`/applications/${data.id}`);
          },
        )
      }
    >
      {label}
    </Button>
  );
}

export function DownloadButtons({ applicationId }: { applicationId: string }) {
  const { pending, run } = useAction();
  const download = (which: "resume" | "coverLetter") =>
    run(
      () => applicationDownloadsAction(applicationId),
      (links) => {
        window.location.assign(links[which]);
      },
    );
  return (
    <>
      <Button variant="secondary" loading={pending} onClick={() => download("resume")}>
        Download resume PDF
      </Button>
      <Button variant="secondary" loading={pending} onClick={() => download("coverLetter")}>
        Download cover letter PDF
      </Button>
    </>
  );
}

export function MarkAppliedButton({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const { pending, run, toast } = useAction();
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Mark as applied</Button>
      </DialogTrigger>
      <DialogContent
        title="Did you apply on the employer's site?"
        description="Doorstep does not submit applications. Mark this only after you have sent your application yourself."
      >
        <div className="flex justify-end gap-3">
          <DialogClose asChild>
            <Button variant="secondary">Not yet</Button>
          </DialogClose>
          <Button
            loading={pending}
            onClick={() =>
              run(
                () => markAppliedAction(applicationId),
                () => {
                  setOpen(false);
                  toast("Marked as applied");
                  router.refresh();
                },
              )
            }
          >
            Yes, I applied
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
