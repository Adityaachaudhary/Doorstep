"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import * as React from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { ACCOUNT } from "@/config/constants";
import {
  changePasswordSchema,
  isDeleteConfirmation,
  nameSchema,
  type ChangePasswordInput,
  type NameInput,
} from "@/lib/validation/account";
import { changePasswordAction, deleteAccountAction, updateNameAction } from "@/server/actions/account";

/** Settings: account forms (task T26, appflow.md 13). */

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-body-sm text-danger">
      {message}
    </p>
  );
}

export function NameForm({ fullName }: { fullName: string | null }) {
  const router = useRouter();
  const { toast } = useToast();
  const [formError, setFormError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
    reset,
  } = useForm<NameInput>({ resolver: zodResolver(nameSchema), defaultValues: { fullName: fullName ?? "" } });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await updateNameAction(values);
    if (!result.ok) {
      const message = result.error.fieldErrors?.fullName?.[0];
      if (message) setError("fullName", { message });
      else setFormError(result.error.message);
      return;
    }
    reset({ fullName: result.data.fullName });
    toast("Name saved.");
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
      <FormError message={formError} />
      <Field id="fullName" label="Name" error={errors.fullName?.message}>
        <Input
          {...fieldProps("fullName", { error: errors.fullName?.message })}
          autoComplete="name"
          {...register("fullName")}
        />
      </Field>
      <div>
        <Button type="submit" variant="secondary" loading={isSubmitting} disabled={!isDirty}>
          Save name
        </Button>
      </div>
    </form>
  );
}

export function PasswordForm() {
  const { toast } = useToast();
  const [formError, setFormError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordInput>({ resolver: zodResolver(changePasswordSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await changePasswordAction(values);
    if (result.ok) {
      reset({ currentPassword: "", password: "", confirmPassword: "" });
      toast("Password changed.");
      return;
    }
    const fields = result.error.fieldErrors ?? {};
    let placed = false;
    for (const [name, messages] of Object.entries(fields)) {
      if (name === "currentPassword" || name === "password" || name === "confirmPassword") {
        setError(name, { message: messages[0] });
        placed = true;
      }
    }
    if (!placed) setFormError(result.error.message);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
      <FormError message={formError} />
      <Field id="currentPassword" label="Current password" error={errors.currentPassword?.message}>
        <Input
          {...fieldProps("currentPassword", { error: errors.currentPassword?.message })}
          type="password"
          autoComplete="current-password"
          {...register("currentPassword")}
        />
      </Field>
      <Field
        id="password"
        label="New password"
        hint="Use at least 8 characters."
        error={errors.password?.message}
      >
        <Input
          {...fieldProps("password", { hint: "Use at least 8 characters.", error: errors.password?.message })}
          type="password"
          autoComplete="new-password"
          {...register("password")}
        />
      </Field>
      <Field id="confirmPassword" label="Confirm new password" error={errors.confirmPassword?.message}>
        <Input
          {...fieldProps("confirmPassword", { error: errors.confirmPassword?.message })}
          type="password"
          autoComplete="new-password"
          {...register("confirmPassword")}
        />
      </Field>
      <div>
        <Button type="submit" variant="secondary" loading={isSubmitting}>
          Change password
        </Button>
      </div>
    </form>
  );
}

export function DeleteAccountButton({ hasSubscription }: { hasSubscription: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const confirmed = isDeleteConfirmation(text);

  const remove = () =>
    startTransition(async () => {
      setError(null);
      const result = await deleteAccountAction(text);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace(result.data.redirectTo);
      router.refresh();
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) {
          setText("");
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="destructive">Delete account</Button>
      </DialogTrigger>
      <DialogContent
        title="Delete your account?"
        description="This cannot be undone. Your profile, resumes, LinkedIn data, job matches, applications, emails, notifications and stored files are deleted, and Doorstep's access to your Gmail is removed."
      >
        <div className="flex flex-col gap-4">
          {hasSubscription ? (
            <p className="text-body-sm">
              Your paid subscription is cancelled now. The rest of this month is not refunded.
            </p>
          ) : null}
          <p className="text-body-sm text-fg-muted">
            Emails already sent and applications you submitted on employer sites are not affected. Download
            your data first if you want a copy.
          </p>
          <FormError message={error} />
          <Field id="confirmation" label={`Type "${ACCOUNT.deleteConfirmPhrase}" to confirm`}>
            <Input
              {...fieldProps("confirmation", {})}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button variant="secondary" disabled={pending}>
                Keep my account
              </Button>
            </DialogClose>
            <Button variant="destructive" disabled={!confirmed} loading={pending} onClick={remove}>
              Delete account
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
