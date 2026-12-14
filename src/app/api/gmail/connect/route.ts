import { NextResponse, type NextRequest } from "next/server";
import {
  GMAIL_COOKIE_PATH,
  GMAIL_STATE_COOKIE,
  GMAIL_STATE_MAX_AGE_SECONDS,
  encodeConnectState,
} from "@/lib/gmail/connect-state";
import { buildGmailAuthUrl, codeChallenge, isGmailConfigured, randomToken } from "@/lib/gmail/oauth";
import { logger } from "@/lib/logger";
import { getCurrentUser } from "@/server/services/auth";

/**
 * "Connect Gmail" (task T20): sends the signed-in user to Google's consent screen for the send-only scope.
 * A state value and a PKCE verifier are kept in a short-lived httpOnly cookie for the callback to check.
 */
export async function GET(request: NextRequest) {
  const { origin } = request.nextUrl;
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(`${origin}/login?next=/settings`);
  if (!isGmailConfigured()) return NextResponse.redirect(`${origin}/settings?gmail=not_configured`);

  const state = randomToken();
  const verifier = randomToken(48);
  const url = buildGmailAuthUrl(state, await codeChallenge(verifier));

  const response = NextResponse.redirect(url);
  response.cookies.set(
    GMAIL_STATE_COOKIE,
    encodeConnectState({
      state,
      verifier,
      userId: user.id,
      expiresAt: Date.now() + GMAIL_STATE_MAX_AGE_SECONDS * 1000,
    }),
    {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: GMAIL_COOKIE_PATH,
      maxAge: GMAIL_STATE_MAX_AGE_SECONDS,
    },
  );
  logger.info("gmail.connect_started");
  return response;
}
