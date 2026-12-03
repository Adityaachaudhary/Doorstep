import type { Metadata } from "next";
import { SignupForm } from "@/components/features/auth/auth-forms";
import { SetupNotice } from "@/components/features/setup-notice";
import { isSupabaseConfigured } from "@/config/env";

export const metadata: Metadata = { title: "Create your account" };

export default function SignupPage() {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  return (
    <>
      <h1 className="mb-4 text-h2">Create your account</h1>
      <SignupForm />
    </>
  );
}
