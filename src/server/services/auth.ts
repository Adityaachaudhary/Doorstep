import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/config/env";
import { createClient } from "@/lib/supabase/server";

export interface SessionUser {
  id: string;
  email: string | null;
  fullName: string | null;
  /** True once the user has confirmed their email (Google accounts arrive confirmed). Outreach requires it (AUTH-04). */
  emailVerified: boolean;
}

/** Current user or null. Safe to call when Supabase is not configured yet. */
export async function getCurrentUser(): Promise<SessionUser | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const meta = user.user_metadata as { full_name?: string; name?: string } | undefined;
  return {
    id: user.id,
    email: user.email ?? null,
    fullName: meta?.full_name ?? meta?.name ?? null,
    emailVerified: Boolean(user.email_confirmed_at),
  };
}

/** For pages that need a signed-in user. The proxy already redirects; this is the second line of defence. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
