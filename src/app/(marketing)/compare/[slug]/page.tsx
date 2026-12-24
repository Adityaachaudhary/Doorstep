import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StartCta } from "@/components/features/marketing/landing-content";
import { siteConfig } from "@/config/site";
import { COMPARISONS, findComparison } from "@/lib/marketing/comparisons";

/** One comparison page (task T44, D-071). */
export function generateStaticParams() {
  return COMPARISONS.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const c = findComparison((await params).slug);
  if (!c) return {};
  return { title: c.title, description: c.description, robots: c.reviewed ? undefined : { index: false } };
}

function checkedDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default async function ComparisonPage({ params }: { params: Promise<{ slug: string }> }) {
  const c = findComparison((await params).slug);
  if (!c) notFound();
  return (
    <div className="mx-auto max-w-180 px-4 py-16 sm:px-6">
      <p className="text-body-sm">
        <Link href="/compare" className="text-primary underline underline-offset-4">
          All comparisons
        </Link>
      </p>
      <h1 className="mt-4 text-h1">{c.title}</h1>
      <p className="mt-4 max-w-prose text-fg-muted">{c.summary}</p>

      <table className="mt-8 w-full border-collapse text-left align-top">
        <caption className="sr-only">{c.title}</caption>
        <thead>
          <tr className="border-b border-line text-body-sm text-fg-muted">
            <th scope="col" className="w-1/5 py-2 pr-4 font-medium">
              <span className="sr-only">Topic</span>
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              {c.name}
            </th>
            <th scope="col" className="py-2 font-medium">
              Doorstep
            </th>
          </tr>
        </thead>
        <tbody>
          {c.rows.map((row) => (
            <tr key={row.topic} className="border-b border-line align-top">
              <th scope="row" className="py-3 pr-4 text-body-sm font-medium">
                {row.topic}
              </th>
              <td className="py-3 pr-4 text-body-sm">{row.them}</td>
              <td className="py-3 text-body-sm">{row.doorstep}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section aria-labelledby="choose-them-heading" className="mt-10">
        <h2 id="choose-them-heading" className="text-h3">
          When {c.name} may suit you better
        </h2>
        <ul className="mt-3 list-disc pl-5 text-fg-muted">
          {c.chooseThem.map((line) => (
            <li key={line} className="mt-1">
              {line}
            </li>
          ))}
        </ul>
      </section>

      <p className="mt-10 text-body-sm text-fg-muted">
        Checked on {checkedDate(c.checkedOn)} from public pages
        {c.sources.length ? ": " : "."}
        {c.sources.map((s, i) => (
          <span key={s.url}>
            {i > 0 ? ", " : null}
            <a
              href={s.url}
              rel="noopener noreferrer nofollow"
              className="text-primary underline underline-offset-4"
            >
              {s.label}
            </a>
          </span>
        ))}
        {c.sources.length ? "." : null} Products change. If something here is out of date, email{" "}
        <a className="text-primary underline underline-offset-4" href={`mailto:${siteConfig.contactEmail}`}>
          {siteConfig.contactEmail}
        </a>{" "}
        and we will fix it.
      </p>
      <StartCta />
    </div>
  );
}
