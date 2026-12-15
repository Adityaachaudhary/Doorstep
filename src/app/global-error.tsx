"use client";

import * as React from "react";
import { reportClientError } from "@/lib/observability/client";
import "./globals.css";

/** Last-resort error page, shown when the root layout itself fails (task T32). Reports the error, scrubbed. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    reportClientError(error);
  }, [error]);

  // The theme provider lives in the root layout, which failed: apply the saved theme here (next-themes key).
  React.useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem("theme");
    } catch {
      // Storage can be blocked; fall back to the system setting.
    }
    const dark =
      saved === "dark" || (saved !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  }, []);

  return (
    <html lang="en">
      <body className="bg-canvas text-fg">
        <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4">
          <h1 className="text-h2">Doorstep could not load</h1>
          <p className="text-body text-fg-muted">Something went wrong on our side. Try again in a moment.</p>
          <div>
            <button
              type="button"
              onClick={reset}
              className="h-10 rounded-control bg-primary px-4 text-body-sm font-semibold text-on-primary"
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
