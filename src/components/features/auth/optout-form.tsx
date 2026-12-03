"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { confirmOptOutAction } from "@/server/actions/optout";

export function OptOutForm({ token }: { token: string }) {
  const [state, setState] = React.useState<"idle" | "done" | "error">("idle");
  const [message, setMessage] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  if (state === "done") {
    return (
      <p role="status" className="text-fg-muted">
        Done. You will not be contacted again through Doorstep.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {state === "error" ? (
        <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-body-sm text-danger">
          {message}
        </p>
      ) : null}
      <div>
        <Button
          loading={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await confirmOptOutAction(token);
              if (result.ok) setState("done");
              else {
                setState("error");
                setMessage(result.error.message);
              }
            })
          }
        >
          Confirm opt-out
        </Button>
      </div>
    </div>
  );
}
