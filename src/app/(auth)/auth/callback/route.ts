import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/config/env";
import { logger } from "@/lib/logger";
import { safeNextPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

const EMAIL_OTP_TYPES: readonly EmailOtpType[] = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
];

function isEmailOtpType(value: string | null): value is EmailOtpType {
  return value !== null && (EMAIL_OTP_TYPES as readonly string[]).includes(value);
}

/**
 * Supabase auth callback: email verification, password reset and Google sign-in all land here.
 * - `code`: PKCE flow (Google, and email links opened in the browser that asked for them).
 * - `token_hash` + `type`: email links that work on any device (needs the email templates set as in Memory.md).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const next = safeNextPath(searchParams.get("next"));
  const failed = NextResponse.redirect(`${origin}/login?error=callback`);

  if (!isSupabaseConfigured()) return failed;
  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      logger.warn("auth.callback_failed", { flow: "code", status: error.status });
      return failed;
    }
    return NextResponse.redirect(`${origin}${next}`);
  }

  if (tokenHash && isEmailOtpType(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) {
      logger.warn("auth.callback_failed", { flow: "token_hash", type, status: error.status });
      return failed;
    }
    return NextResponse.redirect(`${origin}${next}`);
  }

  return failed;
}
