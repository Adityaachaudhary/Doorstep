"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useToast } from "@/components/ui/toast";
import { addTargetCompaniesAction, removeTargetCompanyAction } from "@/server/actions/target-companies";
import type { AddTargetsResult, TargetCompanyItem, TargetStatus } from "@/server/services/target-companies";

/**
 * "Companies you want to work at" under the Outreach tab (T40). The user pastes names, websites or careers
 * links; Doorstep looks for each company's public job board (its jobs then join the user's matches) and for
 * recent news (the company then joins their leads above).
 */

const STATUS: Record<TargetStatus, { label: string; tone: "neutral" | "info" | "success" | "accent" }> = {
  pending: { label: "Checking", tone: "info" },
  board_found: { label: "Job board found", tone: "success" },
  lead: { label: "Recent news", tone: "accent" },
  none: { label: "No board found", tone: "neutral" },
};

function summary(r: AddTargetsResult): string {
  const parts = [`${r.added} ${r.added === 1 ? "company" : "companies"} added`];
  if (r.duplicates) parts.push(`${r.duplicates} already on your list`);
  if (r.invalid) parts.push(`${r.invalid} not understood`);
  if (r.overLimit) parts.push(`${r.overLimit} over today's limit of ${r.dailyLimit}`);
  if (r.notRead) parts.push(`${r.notRead} not read (50 at a time)`);
  return `${parts.join(", ")}.`;
}

function detail(item: TargetCompanyItem): string {
  switch (item.status) {
    case "board_found":
      return item.jobCount
        ? `${item.jobCount} open ${item.jobCount === 1 ? "job" : "jobs"} on its board. Matching ones join your jobs after the next refresh.`
        : "Its jobs join your matches after the next refresh.";
    case "lead":
      return "It has recent news: it is in your companies with news above.";
    case "none":
      return item.domain
        ? "No public job board or recent news yet. Doorstep checks again from time to time."
        : "Add the company's website so Doorstep can look for it.";
    default:
      return "Looking for its job board. This takes a few minutes.";
  }
}

export function TargetCompanies({ items }: { items: TargetCompanyItem[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | undefined>();
  const [pending, startTransition] = React.useTransition();

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim()) {
      setError("Add at least one company.");
      return;
    }
    setError(undefined);
    startTransition(async () => {
      const result = await addTargetCompaniesAction(text);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      toast(summary(result.data), result.data.added ? "success" : "info");
      if (result.data.added) setText("");
      router.refresh();
    });
  };

  return (
    <Panel aria-labelledby="targets-heading">
      <PanelHeader title="Companies you want to work at" />
      <form onSubmit={add} className="flex flex-col gap-3" noValidate>
        <Field
          id="target-companies"
          label="Company names, websites or careers links"
          hint="One per line. For example: razorpay.com, https://jobs.lever.co/acme, or a company name."
          error={error}
        >
          <Textarea
            {...fieldProps("target-companies", {
              hint: "One per line. For example: razorpay.com, https://jobs.lever.co/acme, or a company name.",
              error,
            })}
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={20_000}
          />
        </Field>
        <div>
          <Button type="submit" loading={pending}>
            Add companies
          </Button>
        </div>
      </form>
      {items.length > 0 ? (
        <ul className="mt-4 flex flex-col">
          {items.map((item) => (
            <TargetRow key={item.id} item={item} />
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

function TargetRow({ item }: { item: TargetCompanyItem }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();
  const status = STATUS[item.status];

  const remove = () =>
    startTransition(async () => {
      const result = await removeTargetCompanyAction(item.id);
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      router.refresh();
    });

  return (
    <li className="flex flex-col gap-2 border-t border-line py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body font-semibold">{item.label}</p>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        {item.domain && item.domain !== item.label ? (
          <p className="text-caption text-fg-muted">{item.domain}</p>
        ) : null}
        <p className="mt-1 text-body-sm text-fg-muted">{detail(item)}</p>
      </div>
      <Button variant="ghost" size="sm" loading={pending} onClick={remove}>
        Remove
      </Button>
    </li>
  );
}
