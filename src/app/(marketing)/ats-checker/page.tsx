import type { Metadata } from "next";
import { PublicAtsChecker } from "@/components/features/marketing/public-ats-checker";
import { PUBLIC_ATS } from "@/config/constants";

export const metadata: Metadata = {
  title: "Free ATS resume checker",
  description:
    "Paste your resume and a job description and see how an applicant tracking system reads it. Free, no account.",
};

/** The free public ATS checker (task T44, D-071). */
export default function AtsCheckerPage() {
  return (
    <div className="mx-auto max-w-180 px-4 py-16 sm:px-6">
      <h1 className="text-h1">Free ATS resume checker</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        Paste the text of your resume, and a job description if you have one. You get a score with the checks
        behind it: contact details, sections, length, formatting and the job&apos;s keywords.{" "}
        {PUBLIC_ATS.perDay} free checks a day, no account. Your text is checked and then discarded: nothing is
        saved.
      </p>
      <PublicAtsChecker />
    </div>
  );
}
