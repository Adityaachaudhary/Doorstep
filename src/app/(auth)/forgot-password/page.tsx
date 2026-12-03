import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/features/auth/auth-forms";
import { SetupNotice } from "@/components/features/setup-notice";
import { isSupabaseConfigured } from "@/config/env";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  return (
    <>
      <h1 className="mb-4 text-h2">Reset your password</h1>
      <ForgotPasswordForm />
    </>
  );
}
