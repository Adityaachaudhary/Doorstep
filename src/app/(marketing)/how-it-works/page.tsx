import type { Metadata } from "next";
import Link from "next/link";
import { TwoCategories } from "@/components/features/marketing/how-it-works";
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
    body: "Upload your resume and add your LinkedIn information. Doorstep shows what it understood and you correct it.",
  },
  {
    title: "Get matched jobs",
    body: "Doorstep searches job sources for you and ranks what fits. Each job is placed in one of two categories: Outreach or Apply directly.",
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

const NEVER = [
  "Send an email you have not approved.",
  "Read your inbox. It asks Google only for permission to send.",
  "Submit applications for you, or ask for your job site passwords.",
  "Let a draft or document use facts about you that are not in your resume or profile without flagging them for you to check.",
  "Contact anyone who has opted out.",
];

/** How it works (task T28). */
export default function HowItWorksPage() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6">
      <div className="max-w-[720px]">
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
      </div>

      <section aria-labelledby="categories-heading" className="mt-16 border-t border-line pt-12">
        <h2 id="categories-heading" className="text-h2">
          The two categories
        </h2>
        <div className="mt-6">
          <TwoCategories headingLevel="h3" />
        </div>
      </section>

      <section aria-labelledby="never-heading" className="mt-16 border-t border-line pt-12">
        <h2 id="never-heading" className="text-h2">
          What Doorstep never does
        </h2>
        <ul className="mt-4 flex max-w-prose list-disc flex-col gap-2 pl-5 text-fg-muted">
          {NEVER.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <div className="mt-12">
        <Link href="/signup" className={cn(buttonVariants({ size: "lg" }))}>
          Start free
        </Link>
      </div>
    </div>
  );
}
