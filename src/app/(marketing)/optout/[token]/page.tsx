import type { Metadata } from "next";
import { OptOutForm } from "@/components/features/auth/optout-form";

export const metadata: Metadata = { title: "Opt out", robots: { index: false } };

export default async function OptOutPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="mx-auto max-w-[720px] px-4 py-16 sm:px-6">
      <h1 className="text-h1">Opt out of emails</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        Someone used Doorstep to email you about a job. Confirm below and you will not be contacted again
        through Doorstep.
      </p>
      <div className="mt-6">
        <OptOutForm token={token} />
      </div>
    </div>
  );
}
