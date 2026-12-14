"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Controller, useForm } from "react-hook-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field, fieldProps } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { TagInput } from "@/components/ui/tag-input";
import { useToast } from "@/components/ui/toast";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import {
  REGENERATE_LABELS,
  describeFlag,
  isOpenFlag,
  reviewEditsSchema,
  sectionLabel,
  type AiChanges,
  type RegenerateSection,
  type ReviewFlags,
} from "@/lib/applications/review";
import {
  approveApplicationAction,
  dismissApplicationFlagAction,
  regenerateApplicationSectionAction,
  saveApplicationEditsAction,
} from "@/server/actions/applications";

interface FormValues {
  headline: string;
  summary: string;
  /** One text per role, one point per line. */
  experience: string[];
  skills: string[];
  coverLetter: string;
}

const toLines = (bullets: string[]) => bullets.join("\n");
const fromLines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean);

function AiChanged({ show, text = "Changed by AI" }: { show: boolean; text?: string }) {
  return show ? <Badge tone="accent">{text}</Badge> : null;
}

function Original({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="text-body-sm text-fg-muted">
      <summary className="cursor-pointer text-primary underline-offset-4 hover:underline">{label}</summary>
      <div className="mt-2 rounded-control border border-line bg-surface-muted p-3 whitespace-pre-wrap">
        {children}
      </div>
    </details>
  );
}

function RegenerateButton({
  section,
  disabled,
  onConfirm,
  pending,
}: {
  section: RegenerateSection;
  disabled: boolean;
  onConfirm: () => void;
  pending: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={disabled}>
          Write again
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`Write the ${REGENERATE_LABELS[section]} again?`}
        description="The AI writes this part again from your resume and the job. It counts as one tailored application on your plan. Your text in this part is replaced."
      >
        <div className="flex justify-end gap-3">
          <DialogClose asChild>
            <Button variant="secondary">Keep my text</Button>
          </DialogClose>
          <Button
            loading={pending}
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
          >
            Write again
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The review screen (task T19, appflow.md 9.3): tailored resume and cover letter side by side with the job
 * description, AI checks to resolve or dismiss, save, write a section again, and approve.
 */
export function ReviewForm({
  applicationId,
  editable,
  tailored,
  original,
  coverLetter,
  flags,
  changes,
  jobDescription,
}: {
  applicationId: string;
  editable: boolean;
  tailored: StructuredProfile;
  original: StructuredProfile;
  coverLetter: string;
  flags: ReviewFlags;
  changes: AiChanges | null;
  jobDescription: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  const defaults: FormValues = React.useMemo(
    () => ({
      headline: tailored.headline,
      summary: tailored.summary,
      experience: tailored.experience.map((r) => toLines(r.bullets)),
      skills: tailored.skills,
      coverLetter,
    }),
    [tailored, coverLetter],
  );
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { isDirty },
  } = useForm<FormValues>({ defaultValues: defaults });
  React.useEffect(() => reset(defaults), [defaults, reset]);

  const openFlags = flags.items.filter(isOpenFlag).length;

  const act = (
    key: string,
    fn: () => Promise<{ ok: boolean; error?: { message: string } }>,
    done?: string,
  ) => {
    setBusy(key);
    setFormError(null);
    startTransition(async () => {
      const result = await fn();
      setBusy(null);
      if (!result.ok) {
        const message = result.error?.message ?? "Something went wrong.";
        if (key === "save") setFormError(message);
        else toast(message, "error");
        return;
      }
      if (done) toast(done);
      router.refresh();
    });
  };

  const save = handleSubmit((values) => {
    const edits = {
      headline: values.headline,
      summary: values.summary,
      experience: values.experience.map(fromLines),
      skills: values.skills,
      coverLetter: values.coverLetter,
    };
    const parsed = reviewEditsSchema.safeParse(edits);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Check your changes.");
      return;
    }
    act("save", () => saveApplicationEditsAction(applicationId, parsed.data), "Changes saved");
  });

  const regenerate = (section: RegenerateSection) =>
    act(
      `regen-${section}`,
      () => regenerateApplicationSectionAction(applicationId, section),
      "Written again",
    );

  const regenProps = (section: RegenerateSection) => ({
    section,
    disabled: !editable || isDirty || pending,
    pending: busy === `regen-${section}`,
    onConfirm: () => regenerate(section),
  });

  return (
    <form onSubmit={save} className="flex flex-col gap-6" aria-label="Review documents">
      <Panel aria-labelledby="checks-heading">
        <h2 id="checks-heading" className="mb-3 flex items-center gap-2 text-h3">
          {openFlags > 0 ? (
            <CircleAlert className="size-5 text-danger" strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <CircleCheck className="size-5 text-success" strokeWidth={1.5} aria-hidden="true" />
          )}
          {openFlags > 0
            ? `Checks: ${openFlags} ${openFlags === 1 ? "item needs" : "items need"} your attention`
            : "Checks: nothing needs your attention"}
        </h2>
        <p className="mb-4 text-body-sm text-fg-muted">
          Doorstep compares the AI&apos;s text with your resume. Edit each item away and save, or dismiss it
          if it is true. You can approve once no item is left.
        </p>
        {flags.items.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line">
            {flags.items.map((flag, index) => {
              const open = isOpenFlag(flag);
              return (
                <li
                  key={`${flag.section}-${flag.kind}-${flag.value}`}
                  className="flex items-start justify-between gap-4 py-3"
                >
                  <div>
                    <p className="text-body-sm font-semibold">{sectionLabel(flag.section, tailored)}</p>
                    <p className="text-body-sm">{describeFlag(flag)}</p>
                    {!open && flag.kind !== "skill" ? (
                      <p className="text-caption text-fg-muted">Dismissed</p>
                    ) : null}
                  </div>
                  {open && editable ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={busy === `dismiss-${index}`}
                      disabled={pending}
                      onClick={() =>
                        act(`dismiss-${index}`, () =>
                          dismissApplicationFlagAction(applicationId, { index, value: flag.value }),
                        )
                      }
                    >
                      It is true, dismiss
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </Panel>

      <fieldset disabled={!editable} className="grid gap-6 xl:grid-cols-3">
        <legend className="sr-only">Documents</legend>
        <Panel aria-labelledby="resume-heading" className="flex flex-col gap-5">
          <PanelHeader title="Tailored resume" />
          <p className="-mt-2 text-body-sm text-fg-muted">
            Companies, job titles and dates come from your resume and cannot change here.
          </p>

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AiChanged show={Boolean(changes?.headline || changes?.summary)} />
              </div>
              <RegenerateButton {...regenProps("summary")} />
            </div>
            <Field id="review-headline" label="Headline">
              <Input {...fieldProps("review-headline", {})} {...register("headline")} />
            </Field>
            <Field id="review-summary" label="Summary">
              <Textarea rows={6} {...fieldProps("review-summary", {})} {...register("summary")} />
            </Field>
            {changes?.headline || changes?.summary ? (
              <Original label="Show original headline and summary">
                {[original.headline, original.summary].filter(Boolean).join("\n\n") ||
                  "Empty in your resume."}
              </Original>
            ) : null}
          </div>

          <div className="flex flex-col gap-4 border-t border-line pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-h4">Experience</h3>
              <RegenerateButton {...regenProps("experience")} />
            </div>
            {tailored.experience.map((role, i) => {
              const changed = changes?.bullets[i]?.filter(Boolean).length ?? 0;
              const id = `review-role-${i}`;
              const name = [role.title, role.company].filter(Boolean).join(", ") || `Role ${i + 1}`;
              const dates = [role.start, role.end].filter(Boolean).join(" to ");
              return (
                <div key={id} className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{name}</p>
                    {dates ? <span className="text-body-sm text-fg-muted">{dates}</span> : null}
                    <AiChanged
                      show={changed > 0}
                      text={`${changed} ${changed === 1 ? "point" : "points"} changed by AI`}
                    />
                  </div>
                  <Field id={id} label="Points, one per line">
                    <Textarea rows={5} {...fieldProps(id, {})} {...register(`experience.${i}`)} />
                  </Field>
                  {changed > 0 ? (
                    <Original label="Show original points">
                      {toLines(original.experience[i]?.bullets ?? []) || "No points in your resume."}
                    </Original>
                  ) : null}
                </div>
              );
            })}
            {tailored.experience.length === 0 ? (
              <p className="text-body-sm text-fg-muted">Your resume has no experience entries.</p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 border-t border-line pt-5">
            <div className="flex items-center gap-2">
              <h3 className="text-h4">Skills</h3>
              <AiChanged show={Boolean(changes?.skillsReordered)} text="Reordered by AI" />
            </div>
            <Field id="review-skills" label="Skills" hint="Press Enter or comma to add a skill.">
              <Controller
                control={control}
                name="skills"
                render={({ field }) => (
                  <TagInput id="review-skills" value={field.value} onChange={field.onChange} maxTags={60} />
                )}
              />
            </Field>
          </div>
        </Panel>

        <Panel aria-labelledby="letter-heading" className="flex flex-col gap-3">
          <PanelHeader title="Cover letter" action={<RegenerateButton {...regenProps("cover_letter")} />} />
          <div>
            <AiChanged show text="Written by AI" />
          </div>
          <Field id="review-letter" label="Cover letter text">
            <Textarea
              rows={22}
              className="leading-6"
              {...fieldProps("review-letter", {})}
              {...register("coverLetter")}
            />
          </Field>
        </Panel>

        <Panel aria-labelledby="job-heading" className="flex flex-col gap-3">
          <PanelHeader title="Job description" />
          <div className="max-h-[48rem] overflow-y-auto text-body-sm whitespace-pre-wrap" tabIndex={0}>
            {jobDescription || "The posting has no description."}
          </div>
        </Panel>
      </fieldset>

      {editable ? (
        <div className="flex flex-col gap-3">
          {formError ? (
            <p role="alert" className="text-body-sm text-danger">
              {formError}
            </p>
          ) : null}
          {isDirty ? (
            <p className="text-body-sm text-fg-muted">
              Save your changes before approving or writing a part again.
            </p>
          ) : openFlags > 0 ? (
            <p className="text-body-sm text-fg-muted">Resolve or dismiss every check to approve.</p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              variant="secondary"
              loading={busy === "save"}
              disabled={!isDirty || pending}
            >
              Save changes
            </Button>
            <Button
              type="button"
              loading={busy === "approve"}
              disabled={isDirty || openFlags > 0 || pending}
              onClick={() =>
                act(
                  "approve",
                  () => approveApplicationAction(applicationId),
                  "Documents approved. Download the PDFs and apply on the job site.",
                )
              }
            >
              Approve documents
            </Button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
