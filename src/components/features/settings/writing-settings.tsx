"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { WRITING_RULE_LABELS, type WritingRuleKind } from "@/lib/ai/prompts/outreach-draft";
import { deleteWritingRuleAction, setAttachResumeAction } from "@/server/actions/writing-rules";

/** Settings: the resume attachment and the saved writing rules (T41). */
export function WritingSettings({
  attachResume,
  rules,
}: {
  attachResume: boolean;
  rules: Array<{ id: string; kind: WritingRuleKind; text: string }>;
}) {
  return (
    <div className="flex flex-col gap-6">
      <AttachResumeToggle enabled={attachResume} />
      <div>
        <p className="text-body-sm font-semibold">Writing rules</p>
        {rules.length === 0 ? (
          <p className="mt-1 max-w-prose text-body-sm text-fg-muted">
            No rules yet. Use Save as rule below an email draft, for example your sign-off or a fact about you
            that drafts should mention.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col">
            {rules.map((rule) => (
              <RuleRow key={rule.id} rule={rule} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function AttachResumeToggle({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [checked, setChecked] = React.useState(enabled);
  const [pending, startTransition] = React.useTransition();

  const change = (next: boolean) => {
    setChecked(next);
    startTransition(async () => {
      const result = await setAttachResumeAction(next);
      if (!result.ok) {
        setChecked(!next);
        toast(result.error.message, "error");
        return;
      }
      toast(next ? "New emails will carry your resume." : "New emails will not carry your resume.");
      router.refresh();
    });
  };

  return (
    <div className="flex items-start gap-3">
      <Switch
        id="attach-resume"
        checked={checked}
        disabled={pending}
        onCheckedChange={change}
        aria-describedby="attach-resume-hint"
        className="mt-0.5"
      />
      <div>
        <label htmlFor="attach-resume" className="text-body-sm font-semibold">
          Attach my resume to first emails
        </label>
        <p id="attach-resume-hint" className="mt-1 max-w-prose text-body-sm text-fg-muted">
          Your uploaded resume is attached as a PDF (or a PDF made from your profile when you uploaded a Word
          file or the file is over 2 MB). Applies to emails written after you turn it on. Follow-ups never
          carry it.
        </p>
      </div>
    </div>
  );
}

function RuleRow({ rule }: { rule: { id: string; kind: WritingRuleKind; text: string } }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();
  const remove = () =>
    startTransition(async () => {
      const result = await deleteWritingRuleAction(rule.id);
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      router.refresh();
    });
  return (
    <li className="flex items-start justify-between gap-3 border-t border-line py-3 first:border-t-0">
      <div className="min-w-0">
        <p className="text-caption text-fg-muted">{WRITING_RULE_LABELS[rule.kind]}</p>
        <p className="text-body-sm break-words">{rule.text}</p>
      </div>
      <Button variant="ghost" size="sm" loading={pending} onClick={remove}>
        Remove
      </Button>
    </li>
  );
}
