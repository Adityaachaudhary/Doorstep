import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StartCta } from "@/components/features/marketing/landing-content";
import { isSupabaseConfigured } from "@/config/env";
import { atsLabel, findHiringList, HIRING_LISTS, type HiringCompany } from "@/lib/hiring/lists";
import { loadHiringList } from "@/server/services/public-tools";

/** One public hiring list (task T44, D-071): company names, job counts and website links only, never contacts. */
export const revalidate = 3600;

export function generateStaticParams() {
  return HIRING_LISTS.map((l) => ({ slug: l.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const list = findHiringList((await params).slug);
  return list ? { title: list.title, description: list.description } : {};
}

export default async function HiringListPage({ params }: { params: Promise<{ slug: string }> }) {
  const list = findHiringList((await params).slug);
  if (!list) notFound();

  let companies: HiringCompany[] = [];
  let failed = false;
  if (isSupabaseConfigured()) {
    try {
      companies = await loadHiringList(list);
    } catch {
      failed = true;
    }
  }

  return (
    <div className="mx-auto max-w-180 px-4 py-16 sm:px-6">
      <p className="text-body-sm">
        <Link href="/hiring" className="text-primary underline underline-offset-4">
          All hiring lists
        </Link>
      </p>
      <h1 className="mt-4 text-h1">{list.title}</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        {list.description} Counts are the open jobs Doorstep found on each company&apos;s board. Apply or
        reach out through the company&apos;s own website.
      </p>

      {failed ? (
        <p role="status" className="mt-8 text-fg-muted">
          This list could not load. Try again in a few minutes.
        </p>
      ) : companies.length === 0 ? (
        <p role="status" className="mt-8 text-fg-muted">
          No companies on this list this week yet.
        </p>
      ) : (
        <table className="mt-8 w-full border-collapse text-left">
          <caption className="sr-only">{list.title}</caption>
          <thead>
            <tr className="border-b border-line text-body-sm text-fg-muted">
              <th scope="col" className="py-2 pr-4 font-medium">
                Company
              </th>
              {list.ats ? null : (
                <th scope="col" className="py-2 pr-4 font-medium">
                  Job board
                </th>
              )}
              <th scope="col" className="py-2 text-right font-medium">
                New jobs
              </th>
            </tr>
          </thead>
          <tbody>
            {companies.map((c) => (
              <tr key={`${c.ats}:${c.website}`} className="border-b border-line">
                <td className="py-3 pr-4">
                  <a
                    href={c.website}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {c.name}
                  </a>
                </td>
                {list.ats ? null : <td className="py-3 pr-4 text-fg-muted">{atsLabel(c.ats)}</td>}
                <td className="py-3 text-right tabular-nums">{c.jobCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <StartCta heading="Want the jobs at these companies that fit you?" />
    </div>
  );
}
