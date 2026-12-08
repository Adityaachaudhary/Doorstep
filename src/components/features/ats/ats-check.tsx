"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { runAtsCheckAction } from "@/server/actions/ats";
import type { AtsOverview, AtsResult } from "@/server/services/ats";
import { Notice } from "../notice";
import { AtsReport } from "./ats-report";

function usageText(usage: AtsOverview["usage"]): string {
  if (usage.limit === null) return `Unlimited checks on the ${usage.plan.name} plan.`;
  return `${usage.remaining} of ${usage.limit} checks left this month on the ${usage.plan.name} plan.`;
}

/** Profile > ATS check (task T11): run a check, optionally against a job from the feed, and read the report. */
export function AtsCheckPanel({ overview }: { overview: AtsOverview }) {
  const router = useRouter();
  const [latest, setLatest] = React.useState<AtsResult | null>(overview.latest);
  const [jobId, setJobId] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string>();

  const outOfChecks = overview.usage.remaining === 0;
  const blocked = overview.blocker !== null;
  const jobFieldId = "ats-job";
  const jobHint = overview.jobs.length
    ? "Compare your resume with the words of one job posting. Leave empty to check against your target roles."
    : "Jobs from your feed appear here once Doorstep has found some. Until then the check uses your target roles.";

  const run = async () => {
    setPending(true);
    setError(undefined);
    const result = await runAtsCheckAction({ jobId: jobId || null });
    setPending(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    setLatest(result.data);
    router.refresh();
  };

  return (
    <div className="flex max-w-[720px] flex-col gap-6">
      <section aria-labelledby="ats-run-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="ats-run-heading" className="text-h4">
            Check your resume
          </h2>
          <p className="text-body-sm text-fg-muted">
            Applicant tracking systems read and filter resumes before a person sees them. This check shows how
            well yours can be read and what to fix.
          </p>
        </div>
        {blocked ? (
          <Notice>
            <p>{overview.blocker}</p>
          </Notice>
        ) : (
          <>
            <Field id={jobFieldId} label="Compare with a job" hint={jobHint} optional>
              <Select
                {...fieldProps(jobFieldId, { hint: jobHint })}
                value={jobId}
                onChange={(e) => setJobId(e.target.value)}
                disabled={pending || overview.jobs.length === 0}
              >
                <option value="">No job: use my target roles</option>
                {overview.jobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.company ? `${job.title} at ${job.company}` : job.title}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={run} loading={pending} disabled={pending || outOfChecks}>
                {latest ? "Check again" : "Check my resume"}
              </Button>
              <p className="text-body-sm text-fg-muted">{usageText(overview.usage)}</p>
            </div>
          </>
        )}
        {error ? (
          <p role="alert" className="text-body-sm text-danger">
            {error}
          </p>
        ) : null}
      </section>

      {latest ? <AtsReport score={latest.score} report={latest.report} createdAt={latest.createdAt} /> : null}
    </div>
  );
}
