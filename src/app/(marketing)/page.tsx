import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Timeline } from "@/components/ui/timeline";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/utils";

const FAQ = [
  {
    q: "Does Doorstep send emails without asking me?",
    a: "No. Doorstep drafts each email and you approve that exact email before anything is sent. It sends from your own Gmail account.",
  },
  {
    q: "Does Doorstep apply to jobs for me?",
    a: "No. For jobs where no contact is found, Doorstep prepares a tailored resume and cover letter. You review them once, then apply on the employer's site.",
  },
  {
    q: "Will the AI make things up about me?",
    a: "Doorstep writes only from your resume and LinkedIn information, and flags anything it cannot find in your own data. You review everything before you use it.",
  },
  {
    q: "Can people opt out of emails sent through Doorstep?",
    a: "Yes. Every email includes an opt-out link. Anyone who opts out is never contacted again through Doorstep.",
  },
];

export default function LandingPage() {
  return (
    <>
      <section className="mx-auto grid max-w-[1200px] gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:py-24">
        <div>
          <h1 className="text-h1 sm:text-display">{siteConfig.tagline}</h1>
          <p className="mt-4 max-w-prose text-[18px] leading-7 text-fg-muted">
            Doorstep finds jobs that fit your profile. When it can find the right person, it drafts your
            email. When it cannot, it prepares your resume and cover letter so you can apply. You stay in
            control of every step.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className={cn(buttonVariants({ size: "lg" }))}>
              Start free
            </Link>
            <Link href="/how-it-works" className={cn(buttonVariants({ variant: "secondary", size: "lg" }))}>
              See how it works
            </Link>
          </div>
        </div>

        {/* Flat, accurate excerpt of the product UI. */}
        <div
          aria-label="Example of a job in Doorstep"
          className="rounded-panel border border-line bg-surface p-6"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-h4">Product Analyst</p>
              <p className="text-body-sm text-fg-muted">Acme Labs, Bengaluru, Hybrid</p>
            </div>
            <StatusBadge status="outreach" />
          </div>
          <p className="mt-4 rounded-control bg-surface-muted p-3 text-body-sm">
            <span className="font-semibold">Suggested draft.</span> Hi Priya, I saw the Product Analyst role
            and wanted to share how my SQL and experimentation work fits your team.
          </p>
          <div className="mt-6">
            <Timeline
              steps={[
                { label: "Draft", state: "done", timestamp: "Reviewed by you" },
                { label: "Approved", state: "done", timestamp: "Scheduled to send" },
                { label: "Sent", state: "current", timestamp: "From your Gmail" },
              ]}
            />
          </div>
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto grid max-w-[1200px] gap-8 px-4 py-14 sm:px-6 md:grid-cols-2">
          <div>
            <h2 className="text-h2">Outreach</h2>
            <p className="mt-2 max-w-prose text-fg-muted">
              When Doorstep finds a verified contact at the company, it writes a short, specific email from
              your real experience. You edit it, approve it, and it sends from your Gmail within your daily
              limit.
            </p>
          </div>
          <div>
            <h2 className="text-h2">Apply directly</h2>
            <p className="mt-2 max-w-prose text-fg-muted">
              When there is no contact, Doorstep tailors your resume and writes a cover letter. You review
              them once, download them, and apply on the employer&apos;s site. Then mark the job as applied.
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6">
        <h2 className="text-h2">Common questions</h2>
        <dl className="mt-6 grid gap-6 md:grid-cols-2">
          {FAQ.map((item) => (
            <div key={item.q}>
              <dt className="text-h4">{item.q}</dt>
              <dd className="mt-1 max-w-prose text-fg-muted">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
