"use client";

import { X } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";
import { controlClasses } from "./input";

export interface TagInputProps {
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  maxTags?: number;
  suggestions?: string[];
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

/** Multi-value input: press Enter or comma to add a tag, Backspace on an empty field removes the last one. */
export function TagInput({
  id,
  value,
  onChange,
  placeholder,
  maxTags = 15,
  suggestions = [],
  ...aria
}: TagInputProps) {
  const [draft, setDraft] = React.useState("");

  const add = (raw: string) => {
    const tag = raw.trim().replace(/,$/, "").trim();
    if (!tag || value.some((v) => v.toLowerCase() === tag.toLowerCase()) || value.length >= maxTags) {
      setDraft("");
      return;
    }
    onChange([...value, tag]);
    setDraft("");
  };

  const remaining = suggestions
    .filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()))
    .slice(0, 6);

  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn(
          controlClasses,
          "flex min-h-10 flex-wrap items-center gap-1.5 py-1.5 focus-within:border-primary has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-primary",
        )}
        aria-invalid={aria["aria-invalid"]}
      >
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-tag bg-primary-soft px-2 py-0.5 text-body-sm text-primary"
          >
            {tag}
            <button
              type="button"
              aria-label={`Remove ${tag}`}
              onClick={() => onChange(value.filter((v) => v !== tag))}
              className="rounded-tag hover:bg-surface"
            >
              <X className="size-3.5" strokeWidth={2} aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          placeholder={value.length === 0 ? placeholder : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && draft === "" && value.length > 0) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => draft && add(draft)}
          aria-describedby={aria["aria-describedby"]}
          aria-invalid={aria["aria-invalid"]}
          className="min-w-32 flex-1 bg-transparent text-body outline-none placeholder:text-fg-subtle focus-visible:outline-none"
        />
      </div>
      {remaining.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" aria-label="Suggestions">
          {remaining.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              className="rounded-tag border border-line bg-surface px-2 py-0.5 text-body-sm text-fg-muted hover:bg-surface-muted hover:text-fg"
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
