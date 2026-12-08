"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { RESUME_PARSING } from "@/config/constants";
import { pasteResumeTextAction, readResumeAction } from "@/server/actions/resumes";
import type { ResumeDetails as Details } from "@/server/services/resume-parsing";
import { ResumeEditor } from "./resume-editor";

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-panel border border-line bg-accent-soft p-4 text-body-sm text-fg"
    >
      {children}
    </div>
  );
}

/**
 * Step 2 after upload (task T09): reads the resume, then shows the editor. When the file has no text it
 * offers the paste box; when AI is unavailable or fails, the user can try again or fill the form.
 */
export function ResumeDetails({
  initial,
  submitLabel,
  nextHref,
}: {
  initial: Details;
  submitLabel: string;
  nextHref?: string;
}) {
  const needsRead = initial.state === "unread" || initial.state === "needs_structure";
  const [details, setDetails] = React.useState(initial);
  // A new upload (or an interrupted read) starts in the reading state; the effect below starts the read.
  const [busy, setBusy] = React.useState<"reading" | "pasting" | null>(needsRead ? "reading" : null);
  const [error, setError] = React.useState<string | undefined>();
  const [pasted, setPasted] = React.useState("");
  // Remount the editor whenever a new draft arrives, so its fields show the new values.
  const [draftKey, setDraftKey] = React.useState(0);

  const apply = React.useCallback((result: Awaited<ReturnType<typeof readResumeAction>>) => {
    setBusy(null);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    setDetails(result.data);
    setDraftKey((k) => k + 1);
  }, []);

  const read = async (restructure: boolean) => {
    setBusy("reading");
    setError(undefined);
    apply(await readResumeAction(details.resumeId, restructure));
  };

  const started = React.useRef(false);
  React.useEffect(() => {
    if (!needsRead || started.current) return;
    started.current = true;
    void readResumeAction(initial.resumeId, false).then(apply);
  }, [needsRead, initial.resumeId, apply]);

  const submitPaste = async () => {
    setBusy("pasting");
    setError(undefined);
    const result = await pasteResumeTextAction(details.resumeId, pasted);
    setBusy(null);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    setPasted("");
    setDetails(result.data);
    setDraftKey((k) => k + 1);
  };

  const notReadYet = details.state === "unread" || details.state === "needs_structure";
  if (busy === "reading" || (notReadYet && !error)) {
    return (
      <div role="status" className="flex items-center gap-3 text-body-sm text-fg-muted">
        <Spinner label="Reading your resume" />
        Reading your resume. This can take up to a minute.
      </div>
    );
  }
  if (notReadYet) {
    return (
      <Notice>
        <p>{error}</p>
        <div>
          <Button variant="secondary" size="sm" onClick={() => read(false)}>
            Try again
          </Button>
        </div>
      </Notice>
    );
  }

  if (details.state === "needs_text") {
    const id = "resume-paste";
    const hint = "Open your resume, select all the text, copy it and paste it here.";
    return (
      <div className="flex flex-col gap-4">
        <Notice>
          <p>
            We could not read any text in {details.fileName}. It may be a scanned image. Paste your resume
            text below, or upload a different file above.
          </p>
        </Notice>
        <Field id={id} label="Resume text" hint={hint} error={error}>
          <Textarea
            {...fieldProps(id, { hint, error })}
            className="min-h-48"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            disabled={busy !== null}
          />
        </Field>
        <div>
          <Button
            onClick={submitPaste}
            loading={busy === "pasting"}
            disabled={pasted.trim().length < RESUME_PARSING.minPastedChars}
          >
            Use this text
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {details.state === "manual" ? (
        <Notice>
          <p>Automatic reading is not available right now. Fill in your details below.</p>
        </Notice>
      ) : null}
      {details.state === "ai_failed" ? (
        <Notice>
          <p>We could not sort your resume into sections. Try again, or fill in your details below.</p>
          <div>
            <Button variant="secondary" size="sm" onClick={() => read(true)}>
              Try again
            </Button>
          </div>
        </Notice>
      ) : null}
      {details.state === "ready" && details.unverified.length > 0 ? (
        <Notice>
          <p>
            Check these, because we could not find them in your resume text:{" "}
            <span className="font-semibold">{details.unverified.join(", ")}</span>. Correct or remove them
            before saving.
          </p>
        </Notice>
      ) : null}
      {error ? (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      ) : null}
      <ResumeEditor
        key={draftKey}
        resumeId={details.resumeId}
        profile={details.profile}
        submitLabel={submitLabel}
        nextHref={nextHref}
      />
    </div>
  );
}
