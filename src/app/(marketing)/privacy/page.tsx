import type { Metadata } from "next";
import { ContactLine, LegalPage, type LegalSection } from "@/components/features/legal/legal-page";

export const metadata: Metadata = { title: "Privacy Policy" };

const link = "text-primary underline underline-offset-4";

/** Privacy template (task T27, PRD section 12). Not legal advice; a lawyer reviews it before launch. */
const SECTIONS: LegalSection[] = [
  {
    id: "collect",
    title: "What we collect",
    body: (
      <>
        <p>When you use Doorstep we keep:</p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>your account details: name, email address, and how you sign in;</li>
          <li>
            your job preferences: roles, locations, work mode, job type, experience level, and work
            authorization if you choose to add it;
          </li>
          <li>your resumes and the LinkedIn profile information you upload or paste;</li>
          <li>
            the jobs matched to you, the applications and emails you prepare, their status, and your
            notifications;
          </li>
          <li>if you connect Gmail, your Gmail address and an encrypted permission to send email;</li>
          <li>
            if you pay, your plan and subscription status. Card details are handled by Stripe and never reach
            us;
          </li>
          <li>basic technical logs needed to run and secure the service.</li>
        </ul>
      </>
    ),
  },
  {
    id: "use",
    title: "How we use it",
    body: (
      <>
        <p>
          We use your information only to provide Doorstep to you: to match jobs, draft emails, tailor
          documents, send the emails you approve, enforce plan limits, take payment, keep the service secure,
          and contact you about your account.
        </p>
        <p>We do not sell your information and we do not use it for advertising.</p>
      </>
    ),
  },
  {
    id: "gmail",
    title: "Gmail access",
    body: (
      <>
        <p>
          If you connect Gmail, Doorstep asks Google only for permission to send email on your behalf. It
          cannot read, delete or organise your inbox. Doorstep sends an email only after you approve that
          specific email. You can disconnect at any time in Settings, which also removes Doorstep&apos;s
          access at Google.
        </p>
        <p>
          Doorstep&apos;s use and transfer of information received from Google APIs to any other app will
          adhere to the{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" className={link}>
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. Doorstep does not use Gmail data to train AI models and
          does not sell it or use it for advertising.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    title: "AI processing",
    body: (
      <p>
        To write drafts and tailor documents, Doorstep sends the parts of your resume, profile and the job
        listing that each task needs to an AI provider. The provider processes them to return a result. We
        choose providers that do not use this data to train their models. (Provider terms to be confirmed
        after legal review.)
      </p>
    ),
  },
  {
    id: "contacts",
    title: "People you contact",
    body: (
      <>
        <p>
          To draft outreach, Doorstep looks up business contact details of people at hiring companies: name,
          job title, company, work email and whether the email can be delivered. We get these from contact
          data providers and keep only those fields.
        </p>
        <p>
          Every email sent through Doorstep includes a link to opt out. When someone opts out, their address
          is added to a list that no Doorstep user can email again. We keep that list permanently so the
          opt-out keeps working. A person can also ask us directly to delete their contact details.
        </p>
      </>
    ),
  },
  {
    id: "sharing",
    title: "Services that process data for us",
    body: (
      <>
        <p>We share information only with the services that run Doorstep, and only what each one needs:</p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>Supabase, for the database, file storage and sign-in;</li>
          <li>Google, for sign-in with Google and for sending the emails you approve;</li>
          <li>Stripe, for payments;</li>
          <li>an AI provider, for drafts and tailored documents;</li>
          <li>a contact data provider, for finding and checking work emails;</li>
          <li>our hosting provider (to be named).</li>
        </ul>
        <p>We may also share information when the law requires it.</p>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <p>
        Doorstep uses cookies only to keep you signed in and to protect the Gmail connection step, and stores
        your light or dark theme choice in your browser. We do not use advertising or analytics cookies.
      </p>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <>
        <p>
          We keep your information while your account exists. Generated documents are kept until you delete
          them or your account.
        </p>
        <p>
          When you delete your account we cancel any paid plan, delete your files and your data, and remove
          Doorstep&apos;s access to your Gmail. We keep only a record that an account was deleted, without
          your name or email. Copies in backups are removed as the backups expire (period to be added).
        </p>
      </>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        Data is encrypted in transit. Your Gmail permission is stored encrypted, and each user can reach only
        their own data. No system is perfectly secure; if a breach affects you, we will tell you as the law
        requires.
      </p>
    ),
  },
  {
    id: "choices",
    title: "Your choices and rights",
    body: (
      <>
        <p>
          You can see and correct your information in the app, download a copy of it in Settings with
          &ldquo;Download my data&rdquo;, and delete your account in Settings.
        </p>
        <p>
          Depending on where you live, you may have more rights, such as objecting to processing or
          complaining to a data protection authority. To use them, contact us at the address below. (Rights by
          region to be completed after legal review.)
        </p>
      </>
    ),
  },
  {
    id: "transfers",
    title: "Where data is stored",
    body: (
      <p>
        Our providers may process data in other countries. Where the law requires it, we use the safeguards it
        sets out for these transfers. (Locations to be added after legal review.)
      </p>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>Doorstep is not meant for anyone under 16, and we do not knowingly collect their information.</p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        We may update this policy. The date at the top shows the latest version. If a change matters, we will
        tell you in the app or by email before it applies.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: <ContactLine />,
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={
        <p>
          This policy explains what Doorstep collects, why, and the choices you have. It is a template and
          will be reviewed by a lawyer before launch.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
