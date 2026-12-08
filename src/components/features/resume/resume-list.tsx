"use client";

import { FileText } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { deleteResumeAction, getResumeDownloadUrlAction } from "@/server/actions/resumes";
import type { ResumeSummary } from "@/server/services/resumes";

// Fixed time zone so the server and the browser render the same date (no hydration mismatch).
const uploadedDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

type Busy = { id: string; action: "download" | "delete" } | null;

export function ResumeList({ resumes }: { resumes: ResumeSummary[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<Busy>(null);
  const [confirming, setConfirming] = React.useState<ResumeSummary | null>(null);

  const run = async (
    id: string,
    action: NonNullable<Busy>["action"],
    call: () => Promise<{ ok: true } | { ok: false; error: { message: string } }>,
    success?: string,
  ) => {
    setBusy({ id, action });
    const result = await call();
    setBusy(null);
    if (!result.ok) {
      toast(result.error.message, "error");
      return false;
    }
    if (success) toast(success);
    return true;
  };

  const download = (resume: ResumeSummary) =>
    run(resume.id, "download", async () => {
      const result = await getResumeDownloadUrlAction(resume.id);
      if (result.ok) window.location.assign(result.data.url);
      return result;
    });

  const remove = async (resume: ResumeSummary) => {
    if (await run(resume.id, "delete", () => deleteResumeAction(resume.id), "Resume deleted")) {
      setConfirming(null);
      router.refresh();
    }
  };

  const isBusy = (id: string, action: NonNullable<Busy>["action"]) =>
    busy?.id === id && busy.action === action;

  return (
    <>
      <ul
        className="divide-y divide-line rounded-panel border border-line bg-surface"
        aria-label="Your resume"
      >
        {resumes.map((resume) => (
          <li key={resume.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <FileText
                className="mt-0.5 size-5 shrink-0 text-fg-muted"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="truncate text-body-sm font-semibold">{resume.fileName}</p>
                <p className="text-caption text-fg-muted">
                  {resume.fileType}, uploaded {uploadedDate.format(new Date(resume.uploadedAt))}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                loading={isBusy(resume.id, "download")}
                disabled={busy !== null}
                onClick={() => download(resume)}
                aria-label={`Download ${resume.fileName}`}
              >
                Download
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy !== null}
                onClick={() => setConfirming(resume)}
                aria-label={`Delete ${resume.fileName}`}
              >
                Delete
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <Dialog open={confirming !== null} onOpenChange={(open) => (open ? null : setConfirming(null))}>
        {confirming ? (
          <DialogContent
            title="Delete this resume?"
            description={`${confirming.fileName} will be removed from Doorstep. This cannot be undone.`}
          >
            <p className="mb-4 text-body-sm text-fg-muted">
              Doorstep needs a resume to find jobs. You can upload a new one at any time.
            </p>
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="secondary">Keep resume</Button>
              </DialogClose>
              <Button
                variant="destructive"
                loading={isBusy(confirming.id, "delete")}
                onClick={() => remove(confirming)}
              >
                Delete resume
              </Button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
