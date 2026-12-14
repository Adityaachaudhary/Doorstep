import type { Metadata } from "next";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-[720px] px-4 py-16 sm:px-6">
      <p className="mb-2 inline-block rounded-tag bg-accent-soft px-2 py-0.5 text-caption text-accent">
        {siteConfig.legalNotice}
      </p>
      <h1 className="text-h1">Privacy Policy</h1>
      <div className="mt-6 flex flex-col gap-4 text-fg-muted">
        <p>This policy is a template. Have a lawyer review and complete it before launch.</p>
        <h2 className="text-h3 text-fg">What we collect</h2>
        <p>
          Your account details, job preferences, resume, LinkedIn profile information you provide, and the
          emails and applications you prepare. Work authorization is optional.
        </p>
        <h2 className="text-h3 text-fg">Gmail access</h2>
        <p>
          If you connect Gmail, Doorstep asks only for permission to send email on your behalf. It does not
          read your inbox. Doorstep sends an email only after you approve that specific email. You can
          disconnect at any time in Settings, which also removes Doorstep&apos;s access at Google.
        </p>
        <p>
          Doorstep&apos;s use and transfer of information received from Google APIs to any other app will
          adhere to the{" "}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            className="text-primary underline underline-offset-4"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. Doorstep does not use Gmail data to train AI models and
          does not sell it or use it for advertising.
        </p>
        <h2 className="text-h3 text-fg">Hiring contacts</h2>
        <p>
          To draft outreach, Doorstep looks up business contact details of people at companies. Anyone can opt
          out using the link in every email, and opted-out addresses are never contacted again.
        </p>
        <h2 className="text-h3 text-fg">AI processing</h2>
        <p>
          Your resume and profile text are sent to an AI provider to prepare documents and drafts. We send
          only what each task needs.
        </p>
        <h2 className="text-h3 text-fg">Your choices</h2>
        <p>
          You can export your data and delete your account from Settings. Deleting your account removes your
          data and files.
        </p>
        <h2 className="text-h3 text-fg">Contact</h2>
        <p>
          {siteConfig.legalEntity}. Questions: {siteConfig.contactEmail}.
        </p>
      </div>
    </article>
  );
}
