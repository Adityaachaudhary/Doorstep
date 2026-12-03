import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv, requireEnv } from "@/config/env";

/**
 * Service-role client. SERVER CODE ONLY (server actions, route handlers, Edge Functions, worker).
 * It bypasses RLS: always filter by the authenticated user's id explicitly (docs/rules.md section 6).
 * The file name says "admin" but the app has no admin role; this is just the service-role client.
 */
export function createAdminClient() {
  const env = getPublicEnv();
  return createSupabaseClient(env.NEXT_PUBLIC_SUPABASE_URL, requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
