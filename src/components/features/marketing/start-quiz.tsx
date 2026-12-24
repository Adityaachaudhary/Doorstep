"use client";

import Link from "next/link";
import * as React from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup } from "@/components/ui/radio";
import {
  PREVIEW_LABELS,
  PREVIEW_LEVELS,
  PREVIEW_REGIONS,
  PREVIEW_REMOTE,
  type PreviewJob,
} from "@/lib/preview/quiz";
import { humanize } from "@/lib/utils";
import { previewMatchesAction } from "@/server/actions/preview";

type Errors = Partial<Record<"role" | "level" | "location" | "remote" | "region", string>>;

const options = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
  values.map((value) => ({ value, label: labels[value] }));

export function StartQuiz() {
  const [answers, setAnswers] = React.useState({ role: "", level: "", location: "", remote: "", region: "" });
  const [errors, setErrors] = React.useState<Errors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [jobs, setJobs] = React.useState<PreviewJob[] | null>(null);
  const [pending, startTransition] = React.useTransition();
  const set = (key: keyof typeof answers) => (value: string) => setAnswers((a) => ({ ...a, [key]: value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    startTransition(async () => {
      const result = await previewMatchesAction(answers);
      if (!result.ok) {
        const fields = result.error.fieldErrors ?? {};
        setErrors(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v?.[0]])) as Errors);
        setFormError(result.error.message);
        return;
      }
      setErrors({});
      setJobs(result.data.jobs);
    });
  };

  const roleHint = "One role, for example Data Analyst or Frontend Developer.";
  const locationHint = "A city or country. Leave it empty to see every location.";
  return (
    <>
      <form onSubmit={submit} className="mt-8 flex flex-col gap-6" noValidate>
        <Field id="start-role" label="1. What role do you want?" hint={roleHint} error={errors.role}>
          <Input
            {...fieldProps("start-role", { hint: roleHint, error: errors.role })}
            value={answers.role}
            maxLength={80}
            onChange={(e) => set("role")(e.target.value)}
          />
        </Field>
        <RadioGroup
          id="start-level"
          name="level"
          legend="2. How much experience do you have?"
          options={options(PREVIEW_LEVELS, PREVIEW_LABELS.level)}
          value={answers.level}
          onValueChange={set("level")}
          error={errors.level}
        />
        <Field
          id="start-location"
          label="3. Where do you want to work?"
          hint={locationHint}
          error={errors.location}
          optional
        >
          <Input
            {...fieldProps("start-location", { hint: locationHint, error: errors.location })}
            value={answers.location}
            maxLength={80}
            onChange={(e) => set("location")(e.target.value)}
          />
        </Field>
        <RadioGroup
          id="start-remote"
          name="remote"
          legend="4. Remote work?"
          options={options(PREVIEW_REMOTE, PREVIEW_LABELS.remote)}
          value={answers.remote}
          onValueChange={set("remote")}
          error={errors.remote}
        />
        <RadioGroup
          id="start-region"
          name="region"
          legend="5. Jobs in India or abroad?"
          options={options(PREVIEW_REGIONS, PREVIEW_LABELS.region)}
          value={answers.region}
          onValueChange={set("region")}
          error={errors.region}
        />
        {formError ? (
          <p role="alert" className="text-body-sm text-danger">
            {formError}
          </p>
        ) : null}
        <div>
          <Button type="submit" size="lg" loading={pending}>
            Show my jobs
          </Button>
        </div>
      </form>

      {jobs ? (
        <section aria-labelledby="preview-heading" className="mt-12 border-t border-line pt-8">
          <h2 id="preview-heading" className="text-h3">
            {jobs.length === 0 ? "No jobs found for these answers yet" : `${jobs.length} jobs for you`}
          </h2>
          {jobs.length === 0 ? (
            <p className="mt-2 max-w-prose text-fg-muted">
              Doorstep has no open job that fits these answers right now. Try a broader role or location.
              After you sign up, Doorstep searches again every day and also reads your resume, which finds
              more.
            </p>
          ) : (
            <>
              <p className="mt-2 max-w-prose text-fg-muted">
                A first look from jobs Doorstep has already found. Sign up to see every match with its score,
                the person to email at each company, and the link to apply.
              </p>
              <ul className="mt-6 flex flex-col">
                {jobs.map((job, i) => (
                  <li
                    key={`${job.title}-${job.company}-${i}`}
                    className="border-t border-line py-4 first:border-t-0"
                  >
                    <p className="font-semibold">{job.title}</p>
                    <p className="text-body-sm text-fg-muted">
                      {[job.company, job.location, job.workMode ? humanize(job.workMode) : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="mt-6">
            <Link href="/signup" className={buttonVariants({ size: "lg" })}>
              Sign up to see all your matches
            </Link>
          </div>
        </section>
      ) : null}
    </>
  );
}
