import type { Metadata } from "next";
import { LoginForm } from "@/components/features/auth/auth-forms";
import { SetupNotice } from "@/components/features/setup-notice";
import { isSupabaseConfigured } from "@/config/env";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; deleted?: string }>;
}) {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  const { next, error, deleted } = await searchParams;
  return (
    <>
      <h1 className="mb-4 text-h2">Log in</h1>
      {error ? (
        <p role="alert" className="mb-4 rounded-control bg-danger-soft px-3 py-2 text-body-sm text-danger">
          That sign-in link did not work. Try logging in again.
        </p>
      ) : null}
      {deleted === "1" ? (
        <p role="status" className="mb-4 rounded-control bg-surface-muted px-3 py-2 text-body-sm text-fg">
          Your account and data have been deleted.
        </p>
      ) : null}
      <LoginForm next={next} />
    </>
  );
}
