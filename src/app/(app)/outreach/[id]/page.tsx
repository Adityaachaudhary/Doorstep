import type { Metadata } from "next";
import { PlannedScreen } from "@/components/features/planned-screen";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/server/services/auth";

export const metadata: Metadata = { title: "Email draft" };

export default async function OutreachDraftPage() {
  await requireUser();
  return (
    <>
      <PageHeader title="Email draft" />
      <PlannedScreen
        title="Review your email"
        taskId="T21"
        description="Edit the suggested draft, then approve and schedule it. Nothing is sent without your approval."
      />
    </>
  );
}
