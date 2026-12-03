import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/config/env";
import { safeNextPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

/** Supabase auth callback: email verification, password reset and Google sign-in all land here. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (!isSupabaseConfigured() || !code) return NextResponse.redirect(`${origin}/login?error=callback`);

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(`${origin}/login?error=callback`);
  return NextResponse.redirect(`${origin}${next}`);
}
