"use client";

import Link from "next/link";
import * as React from "react";
import { AtsReport } from "@/components/features/ats/ats-report";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import type { AtsReport as Report } from "@/lib/documents/ats";
import { publicAtsCheckAction } from "@/server/actions/ats-checker";

export function PublicAtsChecker() {
  const [form, setForm] = React.useState({ resume: "", jobTitle: "", jobDescription: "", role: "" });
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<{
    score: number;
    report: Report;
    left: number;
    at: string;
  } | null>(null);
  const [pending, startTransition] = React.useTransition();
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await publicAtsCheckAction(form);
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      setResult({ ...res.data, at: new Date().toISOString() });
    });
  };

  const resumeHint = "Open your resume, select all the text and paste it here.";
  const roleHint = "Used for keywords when you have no job description.";
  return (
    <>
      <form onSubmit={submit} className="mt-8 flex flex-col gap-5" noValidate>
        <Field id="ats-resume" label="Resume text" hint={resumeHint}>
          <Textarea
            {...fieldProps("ats-resume", { hint: resumeHint })}
            rows={12}
            value={form.resume}
            onChange={set("resume")}
          />
        </Field>
        <Field id="ats-job-title" label="Job title" optional>
          <Input id="ats-job-title" value={form.jobTitle} maxLength={200} onChange={set("jobTitle")} />
        </Field>
        <Field id="ats-job" label="Job description" optional>
          <Textarea id="ats-job" rows={8} value={form.jobDescription} onChange={set("jobDescription")} />
        </Field>
        <Field id="ats-role" label="Target role" hint={roleHint} optional>
          <Input
            {...fieldProps("ats-role", { hint: roleHint })}
            value={form.role}
            maxLength={80}
            onChange={set("role")}
          />
        </Field>
        {error ? (
          <p role="alert" className="text-body-sm text-danger">
            {error}
          </p>
        ) : null}
        <div>
          <Button type="submit" size="lg" loading={pending} disabled={!form.resume.trim()}>
            Check my resume
          </Button>
        </div>
      </form>

      {result ? (
        <section aria-label="Your ATS report" className="mt-12 border-t border-line pt-8">
          <AtsReport score={result.score} report={result.report} createdAt={result.at} />
          <p className="mt-6 max-w-prose text-body-sm text-fg-muted">
            This free check reads your pasted text with fixed rules, so it can miss a section a person would
            see. {result.left === 1 ? "1 free check" : `${result.left} free checks`} left today. With an
            account, Doorstep checks the resume details you reviewed, against jobs it found for you.
          </p>
          <div className="mt-4">
            <Link href="/signup" className={buttonVariants({ size: "lg" })}>
              Start free
            </Link>
          </div>
        </section>
      ) : null}
    </>
  );
}
