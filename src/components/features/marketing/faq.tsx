export interface FaqItem {
  q: string;
  a: string;
}

/** Product questions for the landing page (design.md 5.3). Every answer describes what the product does today. */
export const PRODUCT_FAQ: FaqItem[] = [
  {
    q: "Does Doorstep send emails without asking me?",
    a: "No. Doorstep drafts each email and you approve that exact email before anything is sent. It sends from your own Gmail account, within a daily limit.",
  },
  {
    q: "Can Doorstep read my inbox?",
    a: "No. Doorstep asks Google only for permission to send email. It cannot read, delete or organise your mail, and you can disconnect Gmail at any time in Settings.",
  },
  {
    q: "Does Doorstep apply to jobs for me?",
    a: "No. For jobs where no contact is found, Doorstep prepares a tailored resume and cover letter. You review them once, then apply on the employer's site yourself. Doorstep never asks for your job site passwords.",
  },
  {
    q: "Will the AI make things up about me?",
    a: "Doorstep writes only from your resume and LinkedIn information, and flags anything it cannot find in your own data. You review everything before you use it.",
  },
  {
    q: "Can people opt out of emails sent through Doorstep?",
    a: "Yes. Every email includes an opt-out link. Anyone who opts out is never contacted again through Doorstep, by any user.",
  },
  {
    q: "Can I get my data out, or delete it?",
    a: "Yes. In Settings you can download all your data as a file, or delete your account, which removes your data and files.",
  },
];

/** Billing questions for the pricing page; they match the Terms (T27). */
export const PRICING_FAQ: FaqItem[] = [
  {
    q: "Why are prices different in India?",
    a: "Visitors in India see prices in rupees, with GST included; everyone else sees US dollars. You can switch between the two on the pricing page.",
  },
  {
    q: "Is there a free plan?",
    a: "Yes, and it lets you try everything: your profile, resume and LinkedIn import, ATS checks, job refreshes, tailored applications, outreach drafts, startup leads and up to 10 real emails a month (2 a day) from your own Gmail. Pro and Max raise the monthly limits.",
  },
  {
    q: "What happens when I reach a limit?",
    a: "That action pauses until your limits reset at the start of the next month, or until you upgrade. Nothing you have already made is removed.",
  },
  {
    q: "Can I cancel?",
    a: "Yes, at any time in Billing. Your plan stays active until the end of the period you have paid for: the month, or the 3 months of a 3-month pack.",
  },
  {
    q: "What if a payment fails?",
    a: "Your account uses the free plan's limits until the payment is fixed. Your data is not deleted.",
  },
];

export function Faq({ items, title = "Common questions" }: { items: FaqItem[]; title?: string }) {
  return (
    <section aria-labelledby="faq-heading">
      <h2 id="faq-heading" className="text-h2">
        {title}
      </h2>
      <dl className="mt-6 grid gap-6 md:grid-cols-2">
        {items.map((item) => (
          <div key={item.q}>
            <dt className="text-h4">{item.q}</dt>
            <dd className="mt-1 max-w-prose text-fg-muted">{item.a}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
