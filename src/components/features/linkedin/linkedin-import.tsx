"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field, fieldProps } from "@/components/ui/field";
import { FileDrop } from "@/components/ui/file-drop";
import { Input, Textarea } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { LINKEDIN_IMPORT, RESUME_PARSING } from "@/config/constants";
import { uploadDirect } from "@/lib/documents/direct-upload";
import type { ActionResult } from "@/lib/errors";
import {
  deleteLinkedInDataAction,
  finishLinkedInUploadAction,
  importLinkedInTextAction,
  importLinkedInUrlAction,
  restructureLinkedInAction,
  saveLinkedInDetailsAction,
  startLinkedInUploadAction,
} from "@/server/actions/linkedin";
import type { LinkedInDetails, LinkedInSource } from "@/server/services/linkedin";
import { Notice } from "../notice";
import { ResumeEditor } from "../resume/resume-editor";

const SOURCE_LABEL: Record<LinkedInSource, string> = {
  url: "your LinkedIn link",
  pdf: "your LinkedIn profile PDF",
  export: "your LinkedIn data export",
  paste: "pasted profile text",
};

type Busy = "url" | "file" | "paste" | "retry" | "delete" | null;

/**
 * Onboarding step 3 and Profile > LinkedIn (task T10). Primary input: the profile link, fetched only
 * through the gated provider. The PDF, data export and paste options always stay available.
 */
export function LinkedInImport({
  initial,
  savedUrl,
  submitLabel,
  nextHref,
}: {
  initial: LinkedInDetails | null;
  savedUrl: string;
  submitLabel: string;
  nextHref?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [details, setDetails] = React.useState(initial);
  const [busy, setBusy] = React.useState<Busy>(null);
  const [url, setUrl] = React.useState(savedUrl);
  const [urlError, setUrlError] = React.useState<string>();
  const [urlNotice, setUrlNotice] = React.useState<string>();
  const [file, setFile] = React.useState<File | null>(null);
  const [fileError, setFileError] = React.useState<string>();
  const [fileKey, setFileKey] = React.useState(0);
  const [pasted, setPasted] = React.useState("");
  const [pasteError, setPasteError] = React.useState<string>();
  const [tab, setTab] = React.useState("pdf");
  const [showInputs, setShowInputs] = React.useState(initial === null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [draftKey, setDraftKey] = React.useState(0);
  const fallbacksRef = React.useRef<HTMLDivElement>(null);

  const done = (result: ActionResult<LinkedInDetails>, onError: (message: string) => void) => {
    setBusy(null);
    if (!result.ok) {
      onError(result.error.message);
      return false;
    }
    setDetails(result.data);
    setDraftKey((k) => k + 1);
    setShowInputs(false);
    toast("LinkedIn information added");
    router.refresh();
    return true;
  };

  const submitUrl = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy("url");
    setUrlError(undefined);
    setUrlNotice(undefined);
    const result = await importLinkedInUrlAction(url);
    if (!result.ok && (result.error.code === "FEATURE_DISABLED" || result.error.code === "PROVIDER_FAILED")) {
      setBusy(null);
      setUrlNotice(result.error.message);
      // Bring the other options into view; they are the way forward.
      fallbacksRef.current?.scrollIntoView({ block: "nearest" });
      return;
    }
    done(result, setUrlError);
  };

  const submitFile = async () => {
    if (!file) {
      setFileError("Choose a file.");
      return;
    }
    setBusy("file");
    setFileError(undefined);
    const result = await uploadDirect(file, startLinkedInUploadAction, finishLinkedInUploadAction);
    if (done(result, setFileError)) {
      setFile(null);
      setFileKey((k) => k + 1);
    }
  };

  const submitPaste = async () => {
    setBusy("paste");
    setPasteError(undefined);
    if (done(await importLinkedInTextAction(pasted), setPasteError)) setPasted("");
  };

  const retry = async () => {
    if (!details) return;
    setBusy("retry");
    const result = await restructureLinkedInAction(details.importId);
    setBusy(null);
    if (!result.ok) {
      toast(result.error.message, "error");
      return;
    }
    setDetails(result.data);
    setDraftKey((k) => k + 1);
  };

  const remove = async () => {
    setBusy("delete");
    const result = await deleteLinkedInDataAction();
    setBusy(null);
    if (!result.ok) {
      toast(result.error.message, "error");
      return;
    }
    setConfirmDelete(false);
    setDetails(null);
    setShowInputs(true);
    toast("LinkedIn information removed");
    router.refresh();
  };

  const urlId = "linkedin-url";
  const urlHint = "Your own public profile, for example https://www.linkedin.com/in/your-name.";
  const pasteId = "linkedin-paste";
  const pasteHint = "Open your LinkedIn profile, select the text of the page, copy it and paste it here.";

  const inputs = (
    <div className="flex flex-col gap-6">
      <form onSubmit={submitUrl} noValidate className="flex flex-col gap-3">
        <Field id={urlId} label="LinkedIn profile link" hint={urlHint} error={urlError}>
          <Input
            {...fieldProps(urlId, { hint: urlHint, error: urlError })}
            type="url"
            inputMode="url"
            autoComplete="url"
            maxLength={LINKEDIN_IMPORT.maxUrlLength}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={busy !== null}
          />
        </Field>
        <div>
          <Button type="submit" loading={busy === "url"} disabled={busy !== null || !url.trim()}>
            Get my profile
          </Button>
        </div>
        {urlNotice ? (
          <Notice>
            <p>{urlNotice}</p>
          </Notice>
        ) : null}
      </form>

      <div ref={fallbacksRef} className="flex flex-col gap-3">
        <h3 className="text-h4">Other ways to add your LinkedIn information</h3>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList aria-label="Ways to add your LinkedIn information">
            <TabsTrigger value="pdf">Profile PDF</TabsTrigger>
            <TabsTrigger value="export">Data export</TabsTrigger>
            <TabsTrigger value="paste">Paste text</TabsTrigger>
          </TabsList>
          <TabsContent value="pdf" className="flex flex-col gap-4 pt-4">
            <ol className="list-decimal pl-5 text-body-sm text-fg-muted">
              <li>On LinkedIn, open your profile.</li>
              <li>Select Resources (or More) under your name, then Save to PDF.</li>
              <li>Upload the downloaded PDF here.</li>
            </ol>
            {tab === "pdf" ? fileForm("linkedin-pdf", "PDF") : null}
          </TabsContent>
          <TabsContent value="export" className="flex flex-col gap-4 pt-4">
            <ol className="list-decimal pl-5 text-body-sm text-fg-muted">
              <li>
                On LinkedIn, go to Settings and Privacy, then Data privacy, then Get a copy of your data.
              </li>
              <li>
                Choose the option to pick specific data, select Profile, Positions, Education, Skills,
                Projects and Certifications, and request the archive.
              </li>
              <li>LinkedIn emails you when it is ready, usually within minutes. Upload the ZIP file here.</li>
            </ol>
            <p className="text-body-sm text-fg-muted">
              Doorstep reads only your profile files from the archive. Messages, connections and the rest are
              never opened or stored.
            </p>
            {tab === "export" ? fileForm("linkedin-export", "ZIP or CSV") : null}
          </TabsContent>
          <TabsContent value="paste" className="flex flex-col gap-4 pt-4">
            <Field id={pasteId} label="Profile text" hint={pasteHint} error={pasteError}>
              <Textarea
                {...fieldProps(pasteId, { hint: pasteHint, error: pasteError })}
                className="min-h-48"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                disabled={busy !== null}
              />
            </Field>
            <div>
              <Button
                onClick={submitPaste}
                loading={busy === "paste"}
                disabled={busy !== null || pasted.trim().length < RESUME_PARSING.minPastedChars}
              >
                Use this text
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );

  function fileForm(id: string, typeLabel: string) {
    return (
      <div key={`${id}-${fileKey}`} className="flex flex-col gap-4">
        <FileDrop
          id={id}
          name="file"
          accept={id === "linkedin-pdf" ? ["application/pdf"] : ["application/zip", "text/csv"]}
          typeLabel={typeLabel}
          maxBytes={LINKEDIN_IMPORT.maxUploadBytes}
          disabled={busy !== null}
          error={fileError}
          onFileChange={(next) => {
            setFile(next);
            setFileError(undefined);
          }}
        />
        <div>
          <Button onClick={submitFile} loading={busy === "file"} disabled={busy !== null || !file}>
            Upload
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex max-w-[720px] flex-col gap-6">
      {details ? (
        <section aria-labelledby="linkedin-details-heading" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="linkedin-details-heading" className="text-h4">
              Check your LinkedIn details
            </h2>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setShowInputs((v) => !v)}>
                {showInputs ? "Hide import options" : "Import again"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
                Remove
              </Button>
            </div>
          </div>
          <p className="text-body-sm text-fg-muted">
            From {SOURCE_LABEL[details.source]}. Correct anything that is wrong, then save.
          </p>
          {details.state === "manual" ? (
            <Notice>
              <p>Automatic reading is not available right now. Fill in your details below.</p>
            </Notice>
          ) : null}
          {details.state === "needs_structure" ? (
            <Notice>
              <p>We could not sort this into sections. Try again, or fill in your details below.</p>
              <div>
                <Button variant="secondary" size="sm" loading={busy === "retry"} onClick={retry}>
                  Try again
                </Button>
              </div>
            </Notice>
          ) : null}
          {details.unverified.length > 0 ? (
            <Notice>
              <p>
                Check these, because we could not find them in your LinkedIn text:{" "}
                <span className="font-semibold">{details.unverified.join(", ")}</span>.
              </p>
            </Notice>
          ) : null}
        </section>
      ) : null}

      {showInputs ? (
        <section aria-labelledby="linkedin-add-heading" className="flex flex-col gap-3">
          <h2 id="linkedin-add-heading" className="text-h4">
            {details ? "Import your LinkedIn information again" : "Add your LinkedIn information"}
          </h2>
          <p className="text-body-sm text-fg-muted">
            {details
              ? "A new import replaces the current LinkedIn information."
              : "Doorstep combines it with your resume to find better matches."}
          </p>
          {inputs}
        </section>
      ) : null}

      {details ? (
        <ResumeEditor
          key={draftKey}
          recordId={details.importId}
          profile={details.profile}
          submitLabel={submitLabel}
          nextHref={nextHref}
          save={saveLinkedInDetailsAction}
          label="LinkedIn details"
          savedMessage="LinkedIn details saved"
        />
      ) : null}

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent
          title="Remove your LinkedIn information?"
          description="Doorstep deletes the imported details and the saved link. Your resume is not affected."
        >
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="secondary">Keep it</Button>
            </DialogClose>
            <Button variant="destructive" loading={busy === "delete"} onClick={remove}>
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
