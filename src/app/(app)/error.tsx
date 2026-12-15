"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { reportClientError } from "@/lib/observability/client";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    reportClientError(error);
  }, [error]);

  return (
    <EmptyState
      title="This page could not load"
      description="Something went wrong on our side. Try again in a moment."
      action={<Button onClick={reset}>Try again</Button>}
    />
  );
}
