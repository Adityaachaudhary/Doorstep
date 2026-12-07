import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/features/auth/auth-forms";
import { SetupNotice } from "@/components/features/setup-notice";
import { isSupabaseConfigured } from "@/config/env";
import { getCurrentUser } from "@/server/services/auth";

export const metadata: Metadata = { title: "Choose a new password" };

/** Reached from the password reset email: the auth callback signs the user in, then sends them here. */
export default async function ResetPasswordPage() {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  const user = await getCurrentUser();

  if (!user) {
    return (
      <>
        <h1 className="mb-4 text-h2">Reset link expired</h1>
        <p className="mb-4 text-fg-muted">
          This reset link has expired or was already used. Request a new one to choose a password.
        </p>
        <Link href="/forgot-password" className="text-body-sm text-primary underline underline-offset-4">
          Request a new reset link
        </Link>
      </>
    );
  }

  return (
    <>
      <h1 className="mb-4 text-h2">Choose a new password</h1>
      <ResetPasswordForm />
    </>
  );
}
