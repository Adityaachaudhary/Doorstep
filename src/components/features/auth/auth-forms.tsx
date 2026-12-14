"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Controller, useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  forgotSchema,
  loginSchema,
  signupSchema,
  type ForgotInput,
  resetPasswordSchema,
  type LoginInput,
  type ResetPasswordInput,
  type SignupInput,
} from "@/lib/validation/auth";
import {
  forgotPasswordAction,
  googleSignInAction,
  loginAction,
  signupAction,
  updatePasswordAction,
} from "@/server/actions/auth";

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-body-sm text-danger">
      {message}
    </p>
  );
}

function GoogleButton({ next }: { next: string }) {
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="secondary"
        size="lg"
        loading={pending}
        onClick={async () => {
          setPending(true);
          setError(null);
          const result = await googleSignInAction(next);
          if (result.ok) window.location.assign(result.data.url);
          else {
            setError(result.error.message);
            setPending(false);
          }
        }}
      >
        Continue with Google
      </Button>
      <p className="text-caption text-fg-muted">
        By continuing with Google, you agree to the{" "}
        <Link href="/terms" className="text-primary underline underline-offset-4">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="text-primary underline underline-offset-4">
          Privacy Policy
        </Link>
        .
      </p>
      <FormError message={error} />
    </div>
  );
}

function Divider() {
  return (
    <div className="flex items-center gap-3 text-body-sm text-fg-muted" role="separator">
      <span className="h-px flex-1 bg-line" />
      or
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

export function LoginForm({ next }: { next?: string }) {
  const router = useRouter();
  const [formError, setFormError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await loginAction(values, next);
    if (result.ok) {
      router.push(result.data.redirectTo);
      router.refresh();
      return;
    }
    const fields = result.error.fieldErrors ?? {};
    for (const [name, messages] of Object.entries(fields)) {
      if (name === "email" || name === "password") setError(name, { message: messages[0] });
    }
    if (Object.keys(fields).length === 0) setFormError(result.error.message);
  });

  return (
    <div className="flex flex-col gap-5">
      <GoogleButton next={next ?? "/dashboard"} />
      <Divider />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormError message={formError} />
        <Field id="email" label="Email" error={errors.email?.message}>
          <Input
            {...fieldProps("email", { error: errors.email?.message })}
            type="email"
            autoComplete="email"
            {...register("email")}
          />
        </Field>
        <Field id="password" label="Password" error={errors.password?.message}>
          <Input
            {...fieldProps("password", { error: errors.password?.message })}
            type="password"
            autoComplete="current-password"
            {...register("password")}
          />
        </Field>
        <Button type="submit" size="lg" loading={isSubmitting}>
          Log in
        </Button>
      </form>
      <div className="flex flex-wrap justify-between gap-2 text-body-sm">
        <Link href="/forgot-password" className="text-primary underline underline-offset-4">
          Forgot your password?
        </Link>
        <Link href="/signup" className="text-primary underline underline-offset-4">
          Create an account
        </Link>
      </div>
    </div>
  );
}

export function SignupForm() {
  const router = useRouter();
  const [formError, setFormError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    defaultValues: { fullName: "", email: "", password: "", acceptTerms: undefined },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await signupAction(values);
    if (result.ok) {
      if (result.data.needsEmailConfirmation) setSent(true);
      else {
        router.push("/onboarding");
        router.refresh();
      }
      return;
    }
    const fields = result.error.fieldErrors ?? {};
    for (const [name, messages] of Object.entries(fields)) {
      if (name === "email" || name === "password" || name === "fullName")
        setError(name, { message: messages[0] });
    }
    if (Object.keys(fields).length === 0) setFormError(result.error.message);
  });

  if (sent) {
    return (
      <div className="flex flex-col gap-2" role="status">
        <h2 className="text-h3">Check your email</h2>
        <p className="text-fg-muted">
          We sent a link to verify your address. Open it to continue to Doorstep.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <GoogleButton next="/onboarding" />
      <Divider />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormError message={formError} />
        <Field id="fullName" label="Full name" error={errors.fullName?.message}>
          <Input
            {...fieldProps("fullName", { error: errors.fullName?.message })}
            autoComplete="name"
            {...register("fullName")}
          />
        </Field>
        <Field id="email" label="Email" error={errors.email?.message}>
          <Input
            {...fieldProps("email", { error: errors.email?.message })}
            type="email"
            autoComplete="email"
            {...register("email")}
          />
        </Field>
        <Field
          id="password"
          label="Password"
          hint="Use at least 8 characters."
          error={errors.password?.message}
        >
          <Input
            {...fieldProps("password", {
              hint: "Use at least 8 characters.",
              error: errors.password?.message,
            })}
            type="password"
            autoComplete="new-password"
            {...register("password")}
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-start gap-2">
            <Controller
              control={control}
              name="acceptTerms"
              render={({ field }) => (
                <Checkbox
                  id="acceptTerms"
                  checked={field.value === true}
                  onCheckedChange={(checked) => field.onChange(checked === true ? true : undefined)}
                  aria-describedby={errors.acceptTerms ? "acceptTerms-error" : undefined}
                  className="mt-0.5"
                />
              )}
            />
            <label htmlFor="acceptTerms" className="text-body-sm">
              I agree to the{" "}
              <Link href="/terms" className="text-primary underline underline-offset-4">
                Terms
              </Link>{" "}
              and{" "}
              <Link href="/privacy" className="text-primary underline underline-offset-4">
                Privacy Policy
              </Link>
              .
            </label>
          </div>
          {errors.acceptTerms ? (
            <p id="acceptTerms-error" role="alert" className="text-body-sm text-danger">
              Accept the Terms and Privacy Policy to continue.
            </p>
          ) : null}
        </div>
        <Button type="submit" size="lg" loading={isSubmitting}>
          Create account
        </Button>
      </form>
      <p className="text-body-sm">
        Already have an account?{" "}
        <Link href="/login" className="text-primary underline underline-offset-4">
          Log in
        </Link>
      </p>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [done, setDone] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotInput>({ resolver: zodResolver(forgotSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await forgotPasswordAction(values);
    if (result.ok) setDone(true);
    else setFormError(result.error.message);
  });

  if (done) {
    return (
      <p role="status" className="text-fg-muted">
        If an account exists for that email, we sent a link to reset your password.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <FormError message={formError} />
      <Field id="email" label="Email" error={errors.email?.message}>
        <Input
          {...fieldProps("email", { error: errors.email?.message })}
          type="email"
          autoComplete="email"
          {...register("email")}
        />
      </Field>
      <Button type="submit" size="lg" loading={isSubmitting}>
        Send reset link
      </Button>
      <Link href="/login" className="text-body-sm text-primary underline underline-offset-4">
        Back to log in
      </Link>
    </form>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const [formError, setFormError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({ resolver: zodResolver(resetPasswordSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await updatePasswordAction(values);
    if (result.ok) {
      router.push(result.data.redirectTo);
      router.refresh();
      return;
    }
    const fields = result.error.fieldErrors ?? {};
    for (const [name, messages] of Object.entries(fields)) {
      if (name === "password" || name === "confirmPassword") setError(name, { message: messages[0] });
    }
    setFormError(result.error.message);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <FormError message={formError} />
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
      <Button type="submit" size="lg" loading={isSubmitting}>
        Save new password
      </Button>
    </form>
  );
}
