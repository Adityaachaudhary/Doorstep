"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { useToast } from "@/components/ui/toast";
import { WRITING_RULE_LABELS, type WritingRuleKind } from "@/lib/ai/prompts/outreach-draft";
import { saveWritingRuleAction } from "@/server/actions/writing-rules";

/**
 * "Save as rule" below the draft editor (T41): something you fixed in this draft that every future draft
 * should follow. One rule per kind; saving a kind again replaces it. Rules are listed in Settings.
 */
const KINDS = Object.keys(WRITING_RULE_LABELS) as WritingRuleKind[];

const PLACEHOLDER: Record<WritingRuleKind, string> = {
  sign_off: "Best, Asha",
  fact: "I am moving to Pune in March",
  avoid: "Never use the word passionate",
  subject_style: "Short and specific, no questions",
  other: "Keep it under 100 words",
};

export function SaveRule() {
  const { toast } = useToast();
  const [kind, setKind] = React.useState<WritingRuleKind>("sign_off");
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | undefined>();
  const [pending, startTransition] = React.useTransition();

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    startTransition(async () => {
      const result = await saveWritingRuleAction({ kind, text });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setText("");
      toast("Rule saved. New drafts will follow it.");
    });
  };

  const hint = "New drafts follow it. One rule per kind: saving a kind again replaces it.";
  return (
    <Panel className="mt-6">
      <form onSubmit={save} className="flex flex-col gap-3" noValidate>
        <p className="text-h4">Save as rule</p>
        <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
          <Field id="rule-kind" label="Kind">
            <Select id="rule-kind" value={kind} onChange={(e) => setKind(e.target.value as WritingRuleKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {WRITING_RULE_LABELS[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="rule-text" label="Rule" hint={hint} error={error}>
            <Input
              {...fieldProps("rule-text", { hint, error })}
              value={text}
              maxLength={300}
              placeholder={PLACEHOLDER[kind]}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
        </div>
        <div>
          <Button type="submit" variant="secondary" loading={pending} disabled={!text.trim()}>
            Save rule
          </Button>
        </div>
      </form>
    </Panel>
  );
}
