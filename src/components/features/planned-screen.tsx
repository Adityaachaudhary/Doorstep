import type * as React from "react";
import { EmptyState } from "@/components/ui/empty-state";

/** Placeholder for a screen that belongs to a later task. The message tells the developer which task builds it. */
export function PlannedScreen({
  title,
  taskId,
  description,
  action,
}: {
  title: string;
  taskId: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <EmptyState
      title={title}
      description={`${description} This screen is built in task ${taskId} (docs/Task.md).`}
      action={action}
    />
  );
}
