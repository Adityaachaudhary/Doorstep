import { getServerEnv, requireEnv } from "@/config/env";
import { AppError } from "@/lib/errors";

/**
 * Gmail connection (task T20, Architecture 5.10). A separate Google OAuth flow from sign-in that asks only
 * for the send-only Gmail scope plus the minimal identity scopes needed to show which address is connected.
 * The code exchange happens on the server with PKCE and a state cookie. Tokens never reach the browser.
 */

export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const GMAIL_SCOPES = [GMAIL_SEND_SCOPE, "openid", "email"] as const;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

/** Everything the connection needs: the Google OAuth client and the token encryption key. */
export function isGmailConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(
    env.GOOGLE_CLIENT_ID &&
    env.GOOGLE_CLIENT_SECRET &&
    env.GOOGLE_GMAIL_REDIRECT_URI &&
    env.TOKEN_ENCRYPTION_KEY,
  );
}

const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/** Random URL-safe value (state, PKCE verifier). */
export function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** PKCE S256 challenge for a verifier (RFC 7636). */
export async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

export function buildGmailAuthUrl(state: string, challenge: string): string {
  const params = new URLSearchParams({
    client_id: requireEnv("GOOGLE_CLIENT_ID"),
    redirect_uri: requireEnv("GOOGLE_GMAIL_REDIRECT_URI"),
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    // A refresh token is needed to send later; "consent" makes Google return one on every connect.
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${params.toString()}`;
}

export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  id_token?: string;
}

async function postToken(body: Record<string, string>, fetchImpl: typeof fetch): Promise<TokenResponse> {
  let response: Response;
  try {
    response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new AppError("PROVIDER_FAILED", "Google could not be reached. Try connecting again.", error);
  }
  if (!response.ok) {
    throw new AppError(
      "PROVIDER_FAILED",
      "Google did not accept the connection request. Try connecting again.",
    );
  }
  return (await response.json()) as TokenResponse;
}

export function exchangeCode(code: string, verifier: string, fetchImpl: typeof fetch = fetch) {
  return postToken(
    {
      code,
      code_verifier: verifier,
      client_id: requireEnv("GOOGLE_CLIENT_ID"),
      client_secret: requireEnv("GOOGLE_CLIENT_SECRET"),
      redirect_uri: requireEnv("GOOGLE_GMAIL_REDIRECT_URI"),
      grant_type: "authorization_code",
    },
    fetchImpl,
  );
}

export function refreshAccessToken(refreshToken: string, fetchImpl: typeof fetch = fetch) {
  return postToken(
    {
      refresh_token: refreshToken,
      client_id: requireEnv("GOOGLE_CLIENT_ID"),
      client_secret: requireEnv("GOOGLE_CLIENT_SECRET"),
      grant_type: "refresh_token",
    },
    fetchImpl,
  );
}

/** Scopes Google actually granted (the user can untick the Gmail permission on the consent screen). */
export function grantedScopes(scope: string | undefined): string[] {
  return [...new Set((scope ?? "").split(/\s+/).filter(Boolean))].sort();
}

export const hasSendScope = (scopes: string[]) => scopes.includes(GMAIL_SEND_SCOPE);

/** Read the email claim from the id_token received directly from Google over TLS (no signature check needed). */
export function emailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      email?: unknown;
      email_verified?: unknown;
    };
    if (typeof json.email !== "string" || json.email_verified === false) return null;
    return json.email.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Revokes a token at Google, which also ends the refresh token's access. Google answers 400 for a token
 * that is already revoked or expired, which counts as revoked.
 */
export async function revokeToken(
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<"revoked" | "failed"> {
  try {
    const response = await fetchImpl(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok || response.status === 400 ? "revoked" : "failed";
  } catch {
    return "failed";
  }
}
