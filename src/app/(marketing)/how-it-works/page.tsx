import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "How it works" };

const STEPS = [
  {
    title: "Tell us what you want",
    body: "Choose roles, locations, work mode and experience level. Work authorization is optional.",
  },
  {
    title: "Add your resume and LinkedIn profile",
    body: "Upload your resume and share your LinkedIn profile. Doorstep checks what it understood and you correct it.",
  },
  {
    title: "Get matched jobs",
    body: "Doorstep searches job sources for you and ranks what fits. Each job is placed in one of two categories.",
  },
  {
    title: "Act on each job",
    body: "Outreach jobs get a drafted email that you approve. Apply directly jobs get a tailored resume and cover letter that you review once.",
  },
  {
    title: "Track everything",
    body: "One dashboard shows your Outreach and Applied directly jobs by status.",
  },
];

export default function HowItWorksPage() {
  return (
    <div className="mx-auto max-w-[720px] px-4 py-16 sm:px-6">
      <h1 className="text-h1">How it works</h1>
      <ol className="mt-8 flex flex-col gap-6">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-4">
            <span className="tabular flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-body-sm font-semibold text-on-primary">
              {index + 1}
            </span>
            <div>
              <h2 className="text-h3">{step.title}</h2>
              <p className="mt-1 text-fg-muted">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-10">
        <Link href="/signup" className={cn(buttonVariants({ size: "lg" }))}>
          Start free
        </Link>
      </div>
    </div>
  );
}
