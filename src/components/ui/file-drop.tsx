"use client";

import { CircleAlert, FileText, Upload, X } from "lucide-react";
import * as React from "react";
import { FILE_LIMITS } from "@/config/constants";
import { cn } from "@/lib/utils";

export interface FileDropProps {
  id: string;
  name?: string;
  /** Allowed MIME types. The server must still check the content (magic bytes); this only gives early feedback. */
  accept: readonly string[];
  /** Plain-language list of allowed types for messages, for example "PDF or DOCX". */
  typeLabel: string;
  maxBytes?: number;
  disabled?: boolean;
  onFileChange?: (file: File | null) => void;
  /** Error from the server or the form; shown instead of the local check error. */
  error?: string;
  "aria-describedby"?: string;
}

const EXTENSIONS: Record<string, string> = {
  "application/pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/zip": ".zip",
  "text/csv": ".csv",
};

function formatMegabytes(bytes: number) {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

function isAllowed(file: File, accept: readonly string[]) {
  if (accept.includes(file.type)) return true;
  // Some browsers report an empty or generic type; fall back to the extension.
  const name = file.name.toLowerCase();
  return accept.some((type) => EXTENSIONS[type] && name.endsWith(EXTENSIONS[type]));
}

/**
 * Drop zone around a real file input, so it works with the keyboard (Tab, then Enter or Space) and
 * submits with a normal form. Dropped files are copied into the input.
 */
export function FileDrop({
  id,
  name,
  accept,
  typeLabel,
  maxBytes = FILE_LIMITS.maxUploadBytes,
  disabled,
  onFileChange,
  error,
  ...aria
}: FileDropProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);
  const [file, setFile] = React.useState<File | null>(null);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const shownError = error ?? localError;

  const select = (next: File | null) => {
    if (next && !isAllowed(next, accept)) {
      setLocalError(`This file type is not supported. Upload a ${typeLabel} file.`);
      next = null;
    } else if (next && next.size > maxBytes) {
      setLocalError(`This file is larger than ${formatMegabytes(maxBytes)}. Upload a smaller file.`);
      next = null;
    } else {
      setLocalError(null);
    }
    if (!next && inputRef.current) inputRef.current.value = "";
    setFile(next);
    onFileChange?.(next);
  };

  const onDrop = (event: React.DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const dropped = event.dataTransfer.files[0] ?? null;
    if (dropped && inputRef.current && isAllowed(dropped, accept) && dropped.size <= maxBytes) {
      const transfer = new DataTransfer();
      transfer.items.add(dropped);
      inputRef.current.files = transfer.files;
    }
    select(dropped);
  };

  const describedBy = [aria["aria-describedby"], shownError ? `${id}-error` : null].filter(Boolean).join(" ");

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex cursor-pointer flex-col items-start gap-2 rounded-panel border border-dashed border-line-strong bg-surface p-6 transition-colors",
          "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary hover:bg-surface-muted",
          dragging && "border-primary bg-primary-soft",
          shownError && "border-danger",
          disabled && "cursor-not-allowed bg-surface-muted text-fg-subtle hover:bg-surface-muted",
        )}
      >
        <Upload className="size-5 text-fg-muted" strokeWidth={1.5} aria-hidden="true" />
        <span className="text-body-sm font-semibold">
          {dragging ? "Drop the file to upload it" : "Drop a file here or choose one"}
        </span>
        <span className="text-body-sm text-fg-muted">
          {typeLabel}, up to {formatMegabytes(maxBytes)}
        </span>
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="file"
          accept={accept.join(",")}
          disabled={disabled}
          className="sr-only"
          aria-invalid={shownError ? true : undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => select(event.target.files?.[0] ?? null)}
        />
      </label>
      {file ? (
        <div className="flex items-center justify-between gap-3 rounded-control border border-line bg-surface px-3 py-2 text-body-sm">
          <span className="flex min-w-0 items-center gap-2">
            <FileText className="size-4 shrink-0 text-fg-muted" strokeWidth={1.5} aria-hidden="true" />
            <span className="truncate">{file.name}</span>
            <span className="shrink-0 text-fg-muted">{formatMegabytes(file.size)}</span>
          </span>
          <button
            type="button"
            aria-label={`Remove ${file.name}`}
            onClick={() => select(null)}
            className="rounded-control p-0.5 text-fg-muted hover:text-fg"
          >
            <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {shownError ? (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-1.5 text-body-sm text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" strokeWidth={1.5} />
          {shownError}
        </p>
      ) : null}
    </div>
  );
}
