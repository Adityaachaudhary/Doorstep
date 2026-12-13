"use client";

import * as React from "react";
import { JOB_SEARCH } from "@/config/constants";
import { isSearchActive } from "@/lib/jobs/search-progress";
import { getSearchStatusAction } from "@/server/actions/job-search";
import type { SearchRunView } from "@/server/services/job-search";

/**
 * Keeps the latest search run fresh while it is queued or running, by asking the server every few
 * seconds (the search runs in an Edge Function). Calls `onFinished` once when an active run ends.
 */
export function useSearchRun(initial: SearchRunView | null, onFinished?: (run: SearchRunView) => void) {
  const [run, setRun] = React.useState<SearchRunView | null>(initial);
  const finished = React.useRef(onFinished);
  React.useEffect(() => {
    finished.current = onFinished;
  }, [onFinished]);
  const active = isSearchActive(run);

  React.useEffect(() => {
    if (!active) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      const result = await getSearchStatusAction();
      if (stopped || !result.ok) return;
      const next = result.data;
      setRun(next);
      if (next && !isSearchActive(next)) finished.current?.(next);
    }, JOB_SEARCH.pollMs);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [active]);

  return [run, setRun] as const;
}
