"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useToast } from "@/components/ui/toast";
import { createLeadOutreachDraftAction, setLeadStateAction } from "@/server/actions/leads";
import type { LeadItem } from "@/server/services/leads";

/**
 * Company leads under the Outreach tab (T37, D-058): companies with news and no posted job. Each one says why
 * it is there, with the date and a link to the source. "Write email" drafts an email the user still reviews
 * and approves before anything is sent.
 */
export function LeadList({ items }: { items: LeadItem[] }) {
  const [hidden, setHidden] = React.useState<Set<string>>(new Set());
  const visible = items.filter((i) => !hidden.has(i.leadId));
  if (visible.length === 0) return null;
  return (
    <Panel aria-labelledby="leads-heading">
      <PanelHeader title="Companies with news, no job posted" />
      <p className="-mt-2 mb-4 max-w-prose text-body-sm text-fg-muted">
        These companies have not posted a job Doorstep knows of, but something recent suggests they may be
        growing. Write to them about the kind of role you want.
      </p>
      <ul className="flex flex-col">
        {visible.map((item) => (
          <LeadRow
            key={item.leadId}
            item={item}
            onHide={() => setHidden((prev) => new Set(prev).add(item.leadId))}
          />
        ))}
      </ul>
    </Panel>
  );
}

function LeadRow({ item, onHide }: { item: LeadItem; onHide: () => void }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();

  const writeEmail = () =>
    startTransition(async () => {
      const result = await createLeadOutreachDraftAction(item.leadId);
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      router.push(`/outreach/${result.data.id}`);
    });

  const hide = () =>
    startTransition(async () => {
      const result = await setLeadStateAction({ leadId: item.leadId, state: "hidden" });
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      onHide();
      toast("Company hidden");
    });

  const meta = [item.domain, item.location].filter(Boolean).join(", ");
  return (
    <li className="flex flex-col gap-3 border-t border-line py-4 first:border-t-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="text-h4">{item.company}</p>
        {meta ? <p className="truncate text-body-sm text-fg-muted">{meta}</p> : null}
        <p className="mt-1 text-body-sm">
          {item.signal}.{" "}
          <a
            href={item.sourceUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-primary underline underline-offset-4"
          >
            Source
          </a>
        </p>
        {item.founders.length > 0 ? (
          <p className="mt-1 text-caption text-fg-muted">Founders: {item.founders.join("; ")}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusBadge status="outreach" />
          <Badge tone="neutral">No job posted</Badge>
          <span className="text-caption text-fg-muted">{item.kindLabel}</span>
          {item.reasons.slice(0, 2).map((r) => (
            <span key={r} className="text-caption text-fg-muted">
              {r}
            </span>
          ))}
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        {item.draftId ? (
          <Link
            href={`/outreach/${item.draftId}`}
            className="text-body-sm text-primary underline underline-offset-4"
          >
            View email
          </Link>
        ) : (
          <>
            <Button size="sm" loading={pending} onClick={writeEmail}>
              Write email
            </Button>
            <Button variant="ghost" size="sm" disabled={pending} onClick={hide}>
              Hide
            </Button>
          </>
        )}
      </div>
    </li>
  );
}
