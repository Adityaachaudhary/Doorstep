import { NextResponse, type NextRequest } from "next/server";
import {
  GMAIL_COOKIE_PATH,
  GMAIL_STATE_COOKIE,
  checkCallbackState,
  decodeConnectState,
  type GmailResult,
} from "@/lib/gmail/connect-state";
import {
  emailFromIdToken,
  exchangeCode,
  grantedScopes,
  hasSendScope,
  isGmailConfigured,
  revokeToken,
} from "@/lib/gmail/oauth";
import { logger } from "@/lib/logger";
import { getCurrentUser } from "@/server/services/auth";
import { saveGmailConnection } from "@/server/services/gmail";

/**
 * Google sends the user back here after the Gmail consent screen (task T20, Architecture 5.10). The code is
 * exchanged on the server (with the PKCE verifier), the refresh token is encrypted and stored, and the user
 * returns to Settings. No token is ever put in a URL, a page or a log.
 */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const finish = (result: GmailResult) => {
    const response = NextResponse.redirect(`${origin}/settings?gmail=${result}`);
    response.cookies.set(GMAIL_STATE_COOKIE, "", { path: GMAIL_COOKIE_PATH, maxAge: 0 });
    return response;
  };

  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(`${origin}/login?next=/settings`);
  if (!isGmailConfigured()) return finish("not_configured");

  const cookie = decodeConnectState(request.cookies.get(GMAIL_STATE_COOKIE)?.value);
  const problem = checkCallbackState(cookie, {
    state: searchParams.get("state"),
    userId: user.id,
    now: Date.now(),
  });
  if (problem || !cookie) {
    logger.warn("gmail.callback_state", { problem });
    return finish(problem === "expired" || problem === "missing" ? "expired" : "failed");
  }
  const verifier = cookie.verifier;

  const googleError = searchParams.get("error");
  if (googleError) {
    logger.info("gmail.callback_declined", {
      error: googleError === "access_denied" ? googleError : "other",
    });
    return finish(googleError === "access_denied" ? "denied" : "failed");
  }
  const code = searchParams.get("code");
  if (!code) return finish("failed");

  try {
    const tokens = await exchangeCode(code, verifier);
    const scopes = grantedScopes(tokens.scope);
    if (!hasSendScope(scopes)) {
      await revokeToken(tokens.refresh_token ?? tokens.access_token);
      logger.info("gmail.callback_scope_missing");
      return finish("scope_missing");
    }
    const googleEmail = emailFromIdToken(tokens.id_token);
    if (!tokens.refresh_token || !googleEmail) {
      await revokeToken(tokens.refresh_token ?? tokens.access_token);
      logger.warn("gmail.callback_incomplete", {
        refreshToken: Boolean(tokens.refresh_token),
        email: Boolean(googleEmail),
      });
      return finish("failed");
    }
    await saveGmailConnection(user.id, { googleEmail, refreshToken: tokens.refresh_token, scopes });
    return finish("connected");
  } catch (error) {
    logger.error("gmail.callback_failed", { code: (error as { code?: string }).code ?? "unknown" });
    return finish("failed");
  }
}
