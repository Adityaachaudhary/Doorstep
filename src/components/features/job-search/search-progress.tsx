"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Timeline } from "@/components/ui/timeline";
import { matchesText, SEARCH_UNAVAILABLE, searchProgressSteps } from "@/lib/jobs/search-progress";
import { cn } from "@/lib/utils";
import { requestJobSearchAction } from "@/server/actions/job-search";
import type { SearchOverview } from "@/server/services/job-search";
import { Notice } from "../notice";
import { searchUsageText } from "./usage-text";
import { useSearchRun } from "./use-search-run";

/** A queued search normally starts within a minute (Cron); after this long the screen says so. */
const SLOW_START_MS = 5 * 60_000;

/** Onboarding step 5 "Finding jobs for you" (task T14, appflow.md section 4). */
export function SearchProgress({
  overview,
  hasCompletedSearch,
}: {
  overview: SearchOverview | null;
  hasCompletedSearch: boolean;
}) {
  if (!overview) {
    return (
      <Notice>
        <p>{SEARCH_UNAVAILABLE}</p>
        <Link
          href="/onboarding?step=5"
          className={cn(buttonVariants({ variant: "secondary" }), "self-start")}
        >
          Try again
        </Link>
      </Notice>
    );
  }
  return <SearchProgressPanel overview={overview} hasCompletedSearch={hasCompletedSearch} />;
}

function SearchProgressPanel({
  overview,
  hasCompletedSearch,
}: {
  overview: SearchOverview;
  hasCompletedSearch: boolean;
}) {
  const router = useRouter();
  const onFinished = React.useCallback(() => router.refresh(), [router]);
  const [run, setRun] = useSearchRun(overview.latest, onFinished);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (run?.status !== "queued") return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [run?.status]);

  const start = async () => {
    setPending(true);
    setError(undefined);
    const result = await requestJobSearchAction(hasCompletedSearch ? "manual" : "onboarding");
    setPending(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    setRun(result.data);
  };

  if (!overview.profileReady) {
    return (
      <Notice>
        <p>Review your combined profile first. Doorstep searches with it.</p>
        <Link
          href="/onboarding?step=4"
          className={cn(buttonVariants({ variant: "secondary" }), "self-start")}
        >
          Review profile
        </Link>
      </Notice>
    );
  }

  const outOfSearches = overview.usage.remaining === 0;
  const startButton = (label: string) => (
    <div className="flex flex-col gap-2">
      <Button onClick={start} loading={pending} disabled={pending || outOfSearches} className="self-start">
        {label}
      </Button>
      {error ? (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );

  if (!run) {
    return (
      <section aria-labelledby="search-heading" className="flex max-w-[640px] flex-col gap-4">
        <h2 id="search-heading" className="text-h3">
          Start your first job search
        </h2>
        <p className="text-body text-fg-muted">
          Doorstep searches job sources with your profile and ranks the jobs that fit. It takes a few minutes,
          and you can leave this page while it runs.
        </p>
        {startButton("Start job search")}
        <p className="text-caption text-fg-muted">{searchUsageText(overview.usage)}</p>
      </section>
    );
  }

  const heading =
    run.status === "completed"
      ? "Your jobs are ready"
      : run.status === "failed"
        ? "Your job search did not finish"
        : "Finding jobs for you";
  const slowStart = run.status === "queued" && now - new Date(run.createdAt).getTime() > SLOW_START_MS;

  return (
    <section aria-labelledby="search-heading" className="flex max-w-[640px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 id="search-heading" className="text-h3">
          {heading}
        </h2>
        <p className="text-body text-fg-muted" aria-live="polite">
          {run.status === "completed"
            ? matchesText(run.matchesCreated)
            : run.status === "failed"
              ? "Nothing was counted against your plan."
              : "Doorstep is searching job sources and ranking matches. You can leave this page; you will get a notification when your jobs are ready."}
        </p>
      </div>
      <div className="rounded-panel border border-line bg-surface p-4">
        <Timeline steps={searchProgressSteps(run)} />
      </div>
      {slowStart ? (
        <Notice>
          <p>
            This search has not started yet. Searches usually start within a minute; it will start on its own.
          </p>
        </Notice>
      ) : null}
      {run.status === "completed" ? (
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/jobs" className={cn(buttonVariants({ size: "lg" }))}>
            See your jobs
          </Link>
          {run.matchesCreated === 0 ? (
            <Link href="/profile" className="text-body-sm text-primary underline underline-offset-4">
              Edit roles and locations
            </Link>
          ) : null}
        </div>
      ) : null}
      {run.status === "failed" ? startButton("Try again") : null}
      <p className="text-caption text-fg-muted">{searchUsageText(overview.usage)}</p>
    </section>
  );
}
