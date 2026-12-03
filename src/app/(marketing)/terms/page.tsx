import type { Metadata } from "next";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-[720px] px-4 py-16 sm:px-6">
      <p className="mb-2 inline-block rounded-tag bg-accent-soft px-2 py-0.5 text-caption text-accent">
        {siteConfig.legalNotice}
      </p>
      <h1 className="text-h1">Terms of Service</h1>
      <div className="mt-6 flex flex-col gap-4 text-fg-muted">
        <p>These terms are a template. Have a lawyer review and complete them before launch.</p>
        <h2 className="text-h3 text-fg">What Doorstep does</h2>
        <p>
          Doorstep helps you find jobs, prepare application documents, and draft emails to hiring contacts.
          You review and approve what is sent from your Gmail account, and you submit applications yourself.
        </p>
        <h2 className="text-h3 text-fg">Your responsibilities</h2>
        <p>
          You are responsible for the accuracy of your information, for the emails you approve, and for the
          applications you submit. Do not use Doorstep to send spam, misleading messages, or content that
          breaks the law.
        </p>
        <h2 className="text-h3 text-fg">No guarantees</h2>
        <p>Doorstep does not guarantee interviews, replies, or job offers.</p>
        <h2 className="text-h3 text-fg">Third-party services</h2>
        <p>
          Doorstep uses third-party services such as Google, Stripe and AI providers. Their terms apply to
          your use of those services.
        </p>
        <h2 className="text-h3 text-fg">Contact</h2>
        <p>
          {siteConfig.legalEntity}. Questions: {siteConfig.contactEmail}.
        </p>
      </div>
    </article>
  );
}
