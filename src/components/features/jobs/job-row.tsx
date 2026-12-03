"use client";

import { formatDistanceToNowStrict } from "date-fns";
import Link from "next/link";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { humanize } from "@/lib/utils";
import { setMatchStateAction } from "@/server/actions/jobs";
import type { FeedItem } from "@/server/services/jobs";

export function JobRow({ item }: { item: FeedItem }) {
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();

  const setState = (state: "saved" | "hidden" | "new") =>
    startTransition(async () => {
      const result = await setMatchStateAction({ jobId: item.job_id, state });
      if (!result.ok) toast(result.error.message, "error");
      else toast(state === "hidden" ? "Job hidden" : state === "saved" ? "Job saved" : "Job restored");
    });

  const meta = [item.company_name, item.location, item.work_mode ? humanize(item.work_mode) : null]
    .filter(Boolean)
    .join(", ");

  return (
    <li className="flex flex-col gap-3 border-t border-line px-4 py-4 first:border-t-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <Link href={`/jobs/${item.job_id}`} className="text-h4 hover:underline">
          {item.title}
        </Link>
        <p className="truncate text-body-sm text-fg-muted">{meta}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusBadge status={item.route} />
          <span className="tabular text-caption text-fg-muted">Match {Math.round(item.score)}</span>
          {item.posted_at ? (
            <span className="text-caption text-fg-muted">
              Posted {formatDistanceToNowStrict(new Date(item.posted_at), { addSuffix: true })}
            </span>
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        {item.state === "hidden" ? (
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => setState("new")}>
            Restore
          </Button>
        ) : (
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={pending}
              onClick={() => setState(item.state === "saved" ? "new" : "saved")}
            >
              {item.state === "saved" ? "Unsave" : "Save"}
            </Button>
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => setState("hidden")}>
              Hide
            </Button>
          </>
        )}
      </div>
    </li>
  );
}
