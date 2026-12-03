"use client";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <EmptyState
      title="This page could not load"
      description="Something went wrong on our side. Try again in a moment."
      action={<Button onClick={reset}>Try again</Button>}
    />
  );
}
