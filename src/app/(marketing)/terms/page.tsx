import type { Metadata } from "next";
import { ContactLine, LegalPage, type LegalSection } from "@/components/features/legal/legal-page";

export const metadata: Metadata = { title: "Terms of Service" };

/** Terms template (task T27, PRD section 12). Not legal advice; a lawyer reviews it before launch. */
const SECTIONS: LegalSection[] = [
  {
    id: "agreement",
    title: "Agreeing to these terms",
    body: (
      <>
        <p>
          By creating an account, or by continuing with Google, you agree to these terms and to the Privacy
          Policy. If you do not agree, do not use Doorstep.
        </p>
        <p>You must be old enough to enter into a contract where you live, and at least 16.</p>
      </>
    ),
  },
  {
    id: "service",
    title: "What Doorstep does",
    body: (
      <>
        <p>
          Doorstep finds job listings that fit your profile. For each job it either drafts an email to a
          hiring contact at the company, or prepares a tailored resume and cover letter for you to apply with.
        </p>
        <p>
          You approve each email before it is sent. Approved emails are sent from your own Gmail account. You
          submit applications yourself on the employer&apos;s website. Doorstep never submits applications for
          you and never asks for or stores passwords for job sites.
        </p>
      </>
    ),
  },
  {
    id: "no-guarantees",
    title: "No guarantees",
    body: (
      <>
        <p>
          Doorstep does not guarantee interviews, replies, job offers or any other result. Job listings come
          from third parties and may be out of date, closed or inaccurate. Check each listing on the
          employer&apos;s site before you rely on it.
        </p>
      </>
    ),
  },
  {
    id: "your-account",
    title: "Your account",
    body: (
      <>
        <p>
          Keep your sign-in details safe and tell us if you think someone else has used your account. You are
          responsible for what happens in your account.
        </p>
        <p>
          You can export your data and delete your account at any time in Settings. Deleting your account is
          permanent.
        </p>
      </>
    ),
  },
  {
    id: "your-content",
    title: "Your information and documents",
    body: (
      <>
        <p>
          You keep ownership of the resume, profile and other information you give us. You let Doorstep use it
          only to provide the service to you, as described in the Privacy Policy.
        </p>
        <p>
          You confirm that the information you give is true and that you have the right to share it. Do not
          upload information about other people that you are not allowed to share.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    title: "Drafts and tailored documents",
    body: (
      <>
        <p>
          Email drafts, tailored resumes and cover letters are suggestions written with the help of an AI
          service, using only the information in your profile and resume. They can contain mistakes. Read and
          correct them before you approve an email or use a document.
        </p>
        <p>
          You are the sender of every email you approve and the applicant on every application you submit.
        </p>
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: (
      <>
        <p>Do not use Doorstep to:</p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>send spam, misleading messages or messages with a false identity;</li>
          <li>contact people who have opted out, or try to get around the opt-out or the sending limits;</li>
          <li>harass anyone, or send content that is unlawful, abusive or discriminatory;</li>
          <li>make claims about yourself that are not true;</li>
          <li>copy, scrape or resell Doorstep&apos;s data or interfere with the service.</li>
        </ul>
        <p>
          Every email includes a way for the recipient to opt out. Opt-outs apply to all Doorstep users and
          cannot be undone by you.
        </p>
      </>
    ),
  },
  {
    id: "gmail",
    title: "Gmail",
    body: (
      <>
        <p>
          To send emails you connect your Gmail account and give Doorstep permission to send email only. You
          can disconnect at any time in Settings. Google&apos;s terms apply to your Gmail account, and sending
          limits may apply to protect your account&apos;s reputation.
        </p>
      </>
    ),
  },
  {
    id: "plans",
    title: "Plans and payment",
    body: (
      <>
        <p>
          Doorstep has a free plan and paid plans, billed monthly or as a 3-month pack. Each plan has monthly
          limits shown on the pricing page. Prices in India are in rupees and include GST; elsewhere they are
          in US dollars. Prices and limits may change; we will tell you before a change affects a plan you pay
          for.
        </p>
        <p>
          Payments are handled by Stripe. A paid plan renews at the end of each period (a month, or 3 months
          for a 3-month pack) until you cancel. You can cancel or change your plan in Billing; a cancellation
          takes effect at the end of the period you have paid for. If you delete your account, any paid plan
          is cancelled immediately and the rest of that period is not refunded.
        </p>
        <p>
          If a payment fails, your account uses the free plan&apos;s limits until the payment is fixed. Your
          data is not deleted.
        </p>
      </>
    ),
  },
  {
    id: "third-parties",
    title: "Third-party services",
    body: (
      <p>
        Doorstep relies on other services, including Google, Stripe, our database and hosting providers, an AI
        provider and job listing sources. Their own terms apply to your use of them, and we are not
        responsible for their availability.
      </p>
    ),
  },
  {
    id: "suspension",
    title: "Suspension and ending the service",
    body: (
      <p>
        We may suspend or close an account that breaks these terms, for example by sending spam. We may change
        or stop parts of the service; if we close Doorstep, we will give notice so you can export your data.
      </p>
    ),
  },
  {
    id: "liability",
    title: "Liability",
    body: (
      <p>
        Doorstep is provided as it is. To the extent the law allows, we are not liable for indirect losses,
        lost opportunities or the outcome of any application or email. Nothing in these terms limits rights
        you have by law that cannot be limited. (Limits and governing law to be completed after legal review.)
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may update these terms. The date at the top shows the latest version. If a change matters, we will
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

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={
        <p>
          These terms explain the rules for using Doorstep. They are a template and will be reviewed by a
          lawyer before launch.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
