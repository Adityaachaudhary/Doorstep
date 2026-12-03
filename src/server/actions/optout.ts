"use server";

import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { fail, ok, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { headers } from "next/headers";

const tokenSchema = z
  .string()
  .min(16)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/);

/**
 * Public opt-out (task T23, verify against a real database before launch).
 * Never reveals whether a token or address exists: unknown tokens look like success.
 */
export async function confirmOptOutAction(token: string): Promise<ActionResult<null>> {
  const parsed = tokenSchema.safeParse(token);
  if (!parsed.success) return ok(null);
  if (!isSupabaseConfigured()) return fail("FEATURE_DISABLED", "This page is not available yet.");

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!rateLimit(`optout:${ip}`, 10, 60_000).allowed) {
    return fail("RATE_LIMITED", "Too many requests. Try again in a minute.");
  }

  try {
    const admin = createAdminClient();
    const { data: row } = await admin
      .from("optout_tokens")
      .select("token, message_id")
      .eq("token", parsed.data)
      .maybeSingle();
    if (!row) return ok(null);

    const { data: message } = await admin
      .from("outreach_messages")
      .select("contact_id")
      .eq("id", row.message_id)
      .maybeSingle();
    if (!message) return ok(null);

    const { data: contact } = await admin
      .from("contacts")
      .select("email")
      .eq("id", message.contact_id)
      .maybeSingle();
    if (!contact) return ok(null);

    const email = contact.email.toLowerCase();
    await admin
      .from("suppression_list")
      .upsert(
        { email, reason: "opt_out", source: "optout_page" },
        { onConflict: "email", ignoreDuplicates: true },
      );
    await admin.from("optout_tokens").update({ used_at: new Date().toISOString() }).eq("token", parsed.data);

    // Cancel anything still waiting to be sent to this address.
    const { data: sameEmailContacts } = await admin.from("contacts").select("id").eq("email", email);
    const ids = (sameEmailContacts ?? []).map((c) => c.id);
    if (ids.length > 0) {
      await admin
        .from("outreach_messages")
        .update({ status: "cancelled" })
        .in("contact_id", ids)
        .in("status", ["draft", "approved"]);
    }
    logger.info("optout.confirmed");
    return ok(null);
  } catch (error) {
    logger.error("optout.failed", { e: error as Error });
    return fail("INTERNAL", "Something went wrong. Please try again.");
  }
}
