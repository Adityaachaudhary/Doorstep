"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { BillingInterval, Currency } from "@/config/plans";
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
  currency,
  interval,
  label,
  disabled,
  variant = "primary",
}: {
  plan: "pro" | "max";
  currency: Currency;
  interval: BillingInterval;
  label: string;
  disabled?: boolean;
  variant?: "primary" | "secondary";
}) {
  const { pending, go } = useStripeRedirect();
  return (
    <Button
      size="sm"
      variant={variant}
      disabled={disabled}
      loading={pending}
      onClick={() => go(() => checkoutAction({ plan, currency, interval }))}
    >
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
