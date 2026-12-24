import type { Metadata } from "next";
import { StartCta } from "@/components/features/marketing/landing-content";
import { COLD_EMAIL_TEMPLATES, COLD_EMAIL_TIPS } from "@/lib/marketing/cold-email-templates";

export const metadata: Metadata = {
  title: "Cold email templates for job seekers",
  description:
    "Free cold email templates for reaching a hiring manager or founder about a job, plus one follow-up.",
};

/** Free cold email templates (task T44, D-071). */
export default function ColdEmailTemplatesPage() {
  return (
    <div className="mx-auto max-w-180 px-4 py-16 sm:px-6">
      <h1 className="text-h1">Cold email templates for job seekers</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        Short emails to a hiring manager or founder about a job. Replace everything in square brackets with
        your own details. A cold email works best alongside an application, not instead of one.
      </p>

      <section aria-labelledby="tips-heading" className="mt-10">
        <h2 id="tips-heading" className="text-h3">
          Before you send
        </h2>
        <ul className="mt-3 list-disc pl-5">
          {COLD_EMAIL_TIPS.map((tip) => (
            <li key={tip} className="mt-1">
              {tip}
            </li>
          ))}
        </ul>
      </section>

      {COLD_EMAIL_TEMPLATES.map((t) => (
        <section
          key={t.slug}
          aria-labelledby={`${t.slug}-heading`}
          className="mt-10 border-t border-line pt-8"
        >
          <h2 id={`${t.slug}-heading`} className="text-h3">
            {t.title}
          </h2>
          <p className="mt-1 text-body-sm text-fg-muted">{t.when}</p>
          <div className="mt-4 rounded-md border border-line bg-surface p-4">
            <p className="text-body-sm">
              <span className="text-fg-muted">Subject: </span>
              {t.subject}
            </p>
            <pre className="mt-3 font-sans text-body-sm whitespace-pre-wrap">{t.body}</pre>
          </div>
        </section>
      ))}

      <StartCta heading="Doorstep finds the person and drafts the email for you" />
    </div>
  );
}
