import type { Metadata } from "next";
import { buttonVariants } from "@/components/ui/button";

// The token is in the URL: keep it out of search engines and out of Referer headers.
export const metadata: Metadata = {
  title: "Stop digest emails",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Unsubscribe from the daily digest (task T42). Opening the page changes nothing, because mail scanners open
 * links; the user confirms with a form POST. Mail clients' one-click unsubscribe POSTs to the API directly.
 */
export default async function DigestUnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const { result } = await searchParams;
  return (
    <div className="mx-auto max-w-180 px-4 py-16 sm:px-6">
      <h1 className="text-h1">Stop digest emails</h1>
      {result === "done" ? (
        <p role="status" className="mt-4 max-w-prose">
          Done. Doorstep will not send you the daily digest any more. You can turn it back on in Settings.
        </p>
      ) : (
        <>
          <p className="mt-2 max-w-prose text-fg-muted">
            Confirm below to stop the daily email of new job matches. Your account and matches stay as they
            are.
          </p>
          {result === "error" || result === "limited" ? (
            <p
              role="alert"
              className="mt-4 rounded-control bg-danger-soft px-3 py-2 text-body-sm text-danger"
            >
              {result === "limited"
                ? "Too many requests. Wait a minute and try again."
                : "That did not work. Try again in a moment, or turn the digest off in Settings."}
            </p>
          ) : null}
          <form method="post" action="/api/digest/unsubscribe" className="mt-6">
            <input type="hidden" name="token" value={token} />
            <button type="submit" className={buttonVariants()}>
              Stop digest emails
            </button>
          </form>
        </>
      )}
    </div>
  );
}
