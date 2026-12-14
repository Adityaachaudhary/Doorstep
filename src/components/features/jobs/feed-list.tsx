"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { mergePages, visibleUnder } from "@/lib/jobs/feed";
import type { StatusFilter } from "@/lib/jobs/filters";
import { loadMoreJobsAction } from "@/server/actions/jobs";
import type { FeedItem } from "@/server/services/jobs";
import type { MatchState } from "@/types/domain";
import { JobRow } from "./job-row";

/**
 * The feed list with keyset "Show more" (task T16). The first page comes from the server render; more pages
 * are appended in place. `query` is the page's filter query string, so a new filter remounts the list.
 */
export function FeedList({
  items,
  next,
  query,
  status,
  total,
}: {
  items: FeedItem[];
  next: string | null;
  query: string;
  status: StatusFilter;
  total: number;
}) {
  const { toast } = useToast();
  const [more, setMore] = React.useState<FeedItem[][]>([]);
  const [cursor, setCursor] = React.useState<string | null>(next);
  const [states, setStates] = React.useState<Record<string, MatchState>>({});
  const [loading, setLoading] = React.useState(false);

  const merged = mergePages([items, ...more]).map((item) =>
    states[item.job_id] ? { ...item, state: states[item.job_id]! } : item,
  );
  // A job hidden or restored here leaves this view at once; the server refresh then updates the total.
  const shown = merged.filter((item) => visibleUnder(status, item.state));

  const showMore = async () => {
    if (!cursor) return;
    setLoading(true);
    const result = await loadMoreJobsAction({ query, cursor });
    setLoading(false);
    if (!result.ok) {
      toast(result.error.message, "error");
      return;
    }
    setMore((pages) => [...pages, result.data.items]);
    setCursor(result.data.next);
  };

  return (
    <>
      <ul className="overflow-hidden rounded-panel border border-line bg-surface">
        {shown.map((item) => (
          <JobRow
            key={item.job_id}
            item={item}
            onStateChange={(state) => setStates((s) => ({ ...s, [item.job_id]: state }))}
          />
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-body-sm text-fg-muted">
        <span className="tabular" aria-live="polite">
          Showing {shown.length} of {Math.max(total, shown.length)} {total === 1 ? "job" : "jobs"}
        </span>
        {cursor ? (
          <Button variant="secondary" onClick={showMore} loading={loading} disabled={loading}>
            Show more
          </Button>
        ) : null}
      </div>
    </>
  );
}
