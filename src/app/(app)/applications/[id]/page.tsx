import type { Metadata } from "next";
import { PlannedScreen } from "@/components/features/planned-screen";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/server/services/auth";

export const metadata: Metadata = { title: "Review application" };

export default async function ApplicationReviewPage() {
  await requireUser();
  return (
    <>
      <PageHeader title="Review application" />
      <PlannedScreen
        title="Review your tailored documents"
        taskId="T19"
        description="Edit your tailored resume and cover letter, approve them, download the PDFs, open the job site, and mark the job as applied."
      />
    </>
  );
}
