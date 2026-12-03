import { createBrowserClient } from "@supabase/ssr";
import { getPublicEnv } from "@/config/env";

/** Browser client (anon key, RLS applies). Use sparingly; prefer Server Components and Server Actions. */
export function createClient() {
  const env = getPublicEnv();
  return createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
