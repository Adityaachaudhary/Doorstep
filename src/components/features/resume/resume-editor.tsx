"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Controller, useFieldArray, useForm, type FieldErrors } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { TagInput } from "@/components/ui/tag-input";
import { useToast } from "@/components/ui/toast";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import { RESUME_EDITOR, resumeEditorSchema, type ResumeEditorInput } from "@/lib/validation/resume";
import type { ActionResult } from "@/lib/errors";

const EMPTY_ROLE = { company: "", title: "", location: "", start: "", end: "", bullets: [] as string[] };
const EMPTY_SCHOOL = { institution: "", degree: "", field: "", start: "", end: "" };
const EMPTY_PROJECT = { name: "", description: "", link: "" };

/** Error text for a nested field, for example errors.experience[0].company. */
function messageAt(errors: FieldErrors<ResumeEditorInput>, path: string): string | undefined {
  let node: unknown = errors;
  for (const part of path.split(".")) node = (node as Record<string, unknown> | undefined)?.[part];
  const direct = (node as { message?: unknown } | undefined)?.message;
  if (typeof direct === "string") return direct;
  // A list can fail per item (one bullet too long): show the first item error.
  if (node && typeof node === "object") {
    for (const item of Object.values(node)) {
      const message = (item as { message?: unknown } | undefined)?.message;
      if (typeof message === "string") return message;
    }
  }
  return undefined;
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const id = `resume-section-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <fieldset className="flex flex-col gap-4 border-t border-line pt-6">
      <legend className="sr-only">{title}</legend>
      <div className="flex flex-col gap-1">
        <h3 id={id} className="text-h4">
          {title}
        </h3>
        {description ? <p className="text-body-sm text-fg-muted">{description}</p> : null}
      </div>
      {children}
    </fieldset>
  );
}

const grid = "grid gap-4 sm:grid-cols-2";

/**
 * Editor for a structured profile (task T09). Used for the resume and, with its own save action, for
 * LinkedIn data (task T10).
 */
export function ResumeEditor({
  recordId,
  profile,
  submitLabel,
  nextHref,
  save,
  label = "Resume details",
  savedMessage = "Resume details saved",
}: {
  /** The resume or LinkedIn import being edited. */
  recordId: string;
  profile: StructuredProfile;
  submitLabel: string;
  /** Where to go after saving; stays on the page when not set. */
  nextHref?: string;
  save: (recordId: string, values: ResumeEditorInput) => Promise<ActionResult<null>>;
  label?: string;
  savedMessage?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [formError, setFormError] = React.useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ResumeEditorInput>({ resolver: zodResolver(resumeEditorSchema), defaultValues: profile });

  const roles = useFieldArray({ control, name: "experience" });
  const schools = useFieldArray({ control, name: "education" });
  const projects = useFieldArray({ control, name: "projects" });

  const text = (
    path: string,
    label: string,
    opts: { hint?: string; optional?: boolean; area?: boolean } = {},
  ) => {
    const id = `resume-${path.replace(/\./g, "-")}`;
    const error = messageAt(errors, path);
    const Control = opts.area ? Textarea : Input;
    return (
      <Field id={id} label={label} hint={opts.hint} error={error} optional={opts.optional}>
        <Control {...fieldProps(id, { hint: opts.hint, error })} {...register(path as never)} />
      </Field>
    );
  };

  const tags = (
    name: "skills" | "certifications" | "contact.links",
    label: string,
    hint: string,
    maxTags: number,
  ) => {
    const id = `resume-${name.replace(/\./g, "-")}`;
    const error = messageAt(errors, name);
    return (
      <Field id={id} label={label} hint={hint} error={error}>
        <Controller
          control={control}
          name={name}
          render={({ field }) => (
            <TagInput
              {...fieldProps(id, { hint, error })}
              value={field.value}
              onChange={field.onChange}
              maxTags={maxTags}
            />
          )}
        />
      </Field>
    );
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await save(recordId, values);
    if (!result.ok) {
      setFormError(result.error.message);
      return;
    }
    toast(savedMessage);
    if (nextHref) router.push(nextHref);
    else router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" aria-label={label}>
      <Section title="Contact">
        <div className={grid}>
          {text("contact.name", "Full name")}
          {text("contact.location", "Location", { optional: true })}
          {text("contact.email", "Email", { optional: true })}
          {text("contact.phone", "Phone", { optional: true })}
        </div>
        {tags(
          "contact.links",
          "Links",
          "LinkedIn, GitHub or portfolio. Press Enter to add each link.",
          RESUME_EDITOR.links,
        )}
      </Section>

      <Section title="Summary">
        {text("headline", "Headline", { hint: "One line, for example Data Analyst." })}
        {text("summary", "Summary", { optional: true, area: true })}
      </Section>

      <Section title="Experience" description="Newest role first.">
        {roles.fields.map((role, i) => (
          <div key={role.id} className="flex flex-col gap-4 rounded-panel border border-line p-4">
            <div className={grid}>
              {text(`experience.${i}.title`, "Job title")}
              {text(`experience.${i}.company`, "Company")}
              {text(`experience.${i}.start`, "Start", { hint: "For example Jan 2022." })}
              {text(`experience.${i}.end`, "End", { hint: "Or Present." })}
              {text(`experience.${i}.location`, "Location", { optional: true })}
            </div>
            <Controller
              control={control}
              name={`experience.${i}.bullets`}
              render={({ field }) => {
                const id = `resume-experience-${i}-bullets`;
                const hint = "One achievement per line.";
                const error = messageAt(errors, `experience.${i}.bullets`);
                return (
                  <Field id={id} label="What you did" hint={hint} error={error} optional>
                    <Textarea
                      {...fieldProps(id, { hint, error })}
                      className="min-h-32"
                      value={field.value.join("\n")}
                      onChange={(e) => field.onChange(e.target.value.split("\n"))}
                      onBlur={() => {
                        field.onChange(field.value.map((line) => line.trim()).filter(Boolean));
                        field.onBlur();
                      }}
                    />
                  </Field>
                );
              }}
            />
            <div>
              <Button type="button" variant="ghost" size="sm" onClick={() => roles.remove(i)}>
                <Trash2 className="size-4" aria-hidden="true" strokeWidth={1.5} />
                Remove role
              </Button>
            </div>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={roles.fields.length >= RESUME_EDITOR.experience}
            onClick={() => roles.append({ ...EMPTY_ROLE })}
          >
            <Plus className="size-4" aria-hidden="true" strokeWidth={1.5} />
            Add role
          </Button>
        </div>
      </Section>

      <Section title="Education">
        {schools.fields.map((school, i) => (
          <div key={school.id} className="flex flex-col gap-4 rounded-panel border border-line p-4">
            <div className={grid}>
              {text(`education.${i}.institution`, "School")}
              {text(`education.${i}.degree`, "Degree", { optional: true })}
              {text(`education.${i}.field`, "Field of study", { optional: true })}
              {text(`education.${i}.start`, "Start", { optional: true })}
              {text(`education.${i}.end`, "End", { optional: true })}
            </div>
            <div>
              <Button type="button" variant="ghost" size="sm" onClick={() => schools.remove(i)}>
                <Trash2 className="size-4" aria-hidden="true" strokeWidth={1.5} />
                Remove education
              </Button>
            </div>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={schools.fields.length >= RESUME_EDITOR.education}
            onClick={() => schools.append({ ...EMPTY_SCHOOL })}
          >
            <Plus className="size-4" aria-hidden="true" strokeWidth={1.5} />
            Add education
          </Button>
        </div>
      </Section>

      <Section title="Skills">
        {tags("skills", "Skills", "Press Enter to add each skill.", RESUME_EDITOR.skills)}
      </Section>

      <Section title="Projects">
        {projects.fields.map((project, i) => (
          <div key={project.id} className="flex flex-col gap-4 rounded-panel border border-line p-4">
            <div className={grid}>
              {text(`projects.${i}.name`, "Project name")}
              {text(`projects.${i}.link`, "Link", { optional: true })}
            </div>
            {text(`projects.${i}.description`, "Description", { optional: true, area: true })}
            <div>
              <Button type="button" variant="ghost" size="sm" onClick={() => projects.remove(i)}>
                <Trash2 className="size-4" aria-hidden="true" strokeWidth={1.5} />
                Remove project
              </Button>
            </div>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={projects.fields.length >= RESUME_EDITOR.projects}
            onClick={() => projects.append({ ...EMPTY_PROJECT })}
          >
            <Plus className="size-4" aria-hidden="true" strokeWidth={1.5} />
            Add project
          </Button>
        </div>
      </Section>

      <Section title="Certifications">
        {tags(
          "certifications",
          "Certifications",
          "Press Enter to add each one.",
          RESUME_EDITOR.certifications,
        )}
      </Section>

      <div className="flex flex-col gap-3 border-t border-line pt-6">
        {formError ? (
          <p role="alert" className="text-body-sm text-danger">
            {formError}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" loading={isSubmitting}>
            {submitLabel}
          </Button>
          {isDirty ? <span className="text-body-sm text-fg-muted">You have unsaved changes.</span> : null}
        </div>
      </div>
    </form>
  );
}
