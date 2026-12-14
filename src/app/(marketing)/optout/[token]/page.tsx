import type { Metadata } from "next";
import { buttonVariants } from "@/components/ui/button";
import { OPTOUT_MESSAGES, parseOptOutResult } from "@/lib/optout";

// The token is in the URL: keep it out of search engines and out of Referer headers.
export const metadata: Metadata = {
  title: "Opt out",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Public opt-out page (task T23). Opening it changes nothing; the recipient confirms with a plain form POST
 * to /api/optout. The page looks the same for every token, so it never reveals whether one is valid.
 */
export default async function OptOutPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const result = parseOptOutResult((await searchParams).result);

  return (
    <div className="mx-auto max-w-180 px-4 py-16 sm:px-6">
      <h1 className="text-h1">Opt out of emails</h1>
      {result === "done" ? (
        <p role="status" className="mt-4 max-w-prose">
          {OPTOUT_MESSAGES.done}
        </p>
      ) : (
        <>
          <p className="mt-2 max-w-prose text-fg-muted">
            Someone used Doorstep to email you about a job. Confirm below and no Doorstep user will be able to
            email this address again.
          </p>
          {result ? (
            <p
              role="alert"
              className="mt-4 rounded-control bg-danger-soft px-3 py-2 text-body-sm text-danger"
            >
              {OPTOUT_MESSAGES[result]}
            </p>
          ) : null}
          <form method="post" action="/api/optout" className="mt-6">
            <input type="hidden" name="token" value={token} />
            <button type="submit" className={buttonVariants()}>
              Confirm opt-out
            </button>
          </form>
        </>
      )}
    </div>
  );
}
