"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { ActionResult } from "@/lib/errors";
import { checkoutAction, portalAction } from "@/server/actions/billing";

/** Runs a billing action and sends the browser to the Stripe page it returns. */
function useStripeRedirect() {
  const { toast } = useToast();
  const [pending, startTransition] = React.useTransition();
  const go = (fn: () => Promise<ActionResult<{ url: string }>>) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        toast(result.error.message, "error");
        return;
      }
      window.location.assign(result.data.url);
    });
  return { pending, go };
}

export function ChoosePlanButton({
  plan,
  label,
  disabled,
}: {
  plan: "starter" | "pro";
  label: string;
  disabled?: boolean;
}) {
  const { pending, go } = useStripeRedirect();
  return (
    <Button size="sm" disabled={disabled} loading={pending} onClick={() => go(() => checkoutAction(plan))}>
      {label}
    </Button>
  );
}

export function ManageBillingButton({
  label = "Manage billing",
  variant = "secondary",
}: {
  label?: string;
  variant?: "primary" | "secondary";
}) {
  const { pending, go } = useStripeRedirect();
  return (
    <Button variant={variant} loading={pending} onClick={() => go(() => portalAction())}>
      {label}
    </Button>
  );
}
