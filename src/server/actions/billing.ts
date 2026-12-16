"use server";

import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/server/services/auth";
import { openPortal, startCheckout } from "@/server/services/billing";

/** Billing actions (task T25). Each returns a Stripe-hosted URL; the browser goes there. */

const checkoutSchema = z.object({
  plan: z.enum(["pro", "max"]),
  currency: z.enum(["inr", "usd"]),
  interval: z.enum(["month", "quarter"]),
});

async function withUser(event: string, fn: (user: { id: string; email: string | null }) => Promise<string>) {
  try {
    if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "Supabase is not configured yet.");
    const user = await getCurrentUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    if (!rateLimit(`billing:${user.id}`, 10, 60_000).allowed) {
      return fail("RATE_LIMITED", "Too many requests. Try again in a minute.");
    }
    return ok({ url: await fn(user) });
  } catch (error) {
    return toFailure(error, (e) => logger.error(event, { e: e as Error }));
  }
}

export async function checkoutAction(choice: unknown): Promise<ActionResult<{ url: string }>> {
  const parsed = checkoutSchema.safeParse(choice);
  if (!parsed.success) return fail("VALIDATION", "Choose a paid plan.");
  const { plan, currency, interval } = parsed.data;
  return withUser("billing.checkout_error", (user) => startCheckout(user, plan, currency, interval));
}

export async function portalAction(): Promise<ActionResult<{ url: string }>> {
  return withUser("billing.portal_error", (user) => openPortal(user.id));
}
