import type * as React from "react";
import { siteConfig } from "@/config/site";

export interface LegalSection {
  id: string;
  title: string;
  body: React.ReactNode;
}

/**
 * Terms and Privacy layout (task T27, design.md 10): plain English headings, short paragraphs, the
 * "Template, pending legal review" label until a lawyer approves the text, and a list of sections.
 */
export function LegalPage({
  title,
  intro,
  sections,
}: {
  title: string;
  intro: React.ReactNode;
  sections: LegalSection[];
}) {
  return (
    <article className="mx-auto max-w-[720px] px-4 py-16 sm:px-6">
      <p className="mb-3 inline-block rounded-tag bg-accent-soft px-2 py-0.5 text-caption text-accent">
        {siteConfig.legalNotice}
      </p>
      <h1 className="text-h1">{title}</h1>
      <p className="mt-2 text-body-sm text-fg-muted">Last updated {siteConfig.legalUpdated}</p>
      <div className="mt-6 flex flex-col gap-4 text-fg-muted">{intro}</div>

      <nav aria-label="On this page" className="mt-8 rounded-panel border border-line bg-surface p-4">
        <h2 className="text-body-sm font-semibold text-fg">On this page</h2>
        <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-body-sm">
          {sections.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="text-primary underline-offset-4 hover:underline">
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-8 flex flex-col gap-8">
        {sections.map((s, i) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-heading`} className="scroll-mt-24">
            <h2 id={`${s.id}-heading`} className="text-h3 text-fg">
              {i + 1}. {s.title}
            </h2>
            <div className="mt-3 flex flex-col gap-3 text-fg-muted">{s.body}</div>
          </section>
        ))}
      </div>
    </article>
  );
}

export function ContactLine() {
  return (
    <p>
      {siteConfig.legalEntity}. Email{" "}
      <a className="text-primary underline underline-offset-4" href={`mailto:${siteConfig.contactEmail}`}>
        {siteConfig.contactEmail}
      </a>
      .
    </p>
  );
}
