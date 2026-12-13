"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { isSearchActive, SEARCH_UNAVAILABLE } from "@/lib/jobs/search-progress";
import { requestJobSearchAction } from "@/server/actions/job-search";
import type { SearchOverview, SearchRunView } from "@/server/services/job-search";
import { searchUsageText } from "./usage-text";
import { useSearchRun } from "./use-search-run";

/** Jobs > "Refresh jobs" (task T14): queues a counted search and shows progress until it ends. */
export function RefreshJobsButton({ overview }: { overview: SearchOverview | null }) {
  if (!overview) {
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <Button variant="secondary" disabled>
          Refresh jobs
        </Button>
        <p className="text-caption text-fg-muted">{SEARCH_UNAVAILABLE}</p>
      </div>
    );
  }
  return <RefreshPanel overview={overview} />;
}

function RefreshPanel({ overview }: { overview: SearchOverview }) {
  const router = useRouter();
  const { toast } = useToast();
  const onFinished = React.useCallback(
    (run: SearchRunView) => {
      router.refresh();
      if (run.status === "completed") {
        toast(
          run.matchesCreated === 1
            ? "Jobs refreshed: 1 new job"
            : `Jobs refreshed: ${run.matchesCreated} new jobs`,
        );
      } else {
        toast("The job search did not finish. Nothing was counted.", "error");
      }
    },
    [router, toast],
  );
  const [run, setRun] = useSearchRun(overview.latest, onFinished);
  const [pending, setPending] = React.useState(false);
  const active = isSearchActive(run);

  const refresh = async () => {
    setPending(true);
    const result = await requestJobSearchAction("manual");
    setPending(false);
    if (!result.ok) {
      toast(result.error.message, "error");
      return;
    }
    setRun(result.data);
  };

  const disabledReason = !overview.profileReady
    ? "Finish your profile to search for jobs."
    : overview.usage.remaining === 0
      ? `No job searches left this month on the ${overview.usage.plan.name} plan.`
      : undefined;

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Button
        variant="secondary"
        onClick={refresh}
        loading={pending || active}
        disabled={pending || active || Boolean(disabledReason)}
        title={disabledReason}
      >
        {active ? "Searching" : "Refresh jobs"}
      </Button>
      <p className="text-caption text-fg-muted" aria-live="polite">
        {active
          ? "Finding new jobs for you. This takes a few minutes."
          : (disabledReason ?? searchUsageText(overview.usage))}
      </p>
    </div>
  );
}
