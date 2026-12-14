import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GMAIL_RESULTS,
  checkCallbackState,
  decodeConnectState,
  encodeConnectState,
  parseGmailResult,
  sameString,
} from "@/lib/gmail/connect-state";
import {
  GMAIL_SEND_SCOPE,
  buildGmailAuthUrl,
  codeChallenge,
  emailFromIdToken,
  exchangeCode,
  grantedScopes,
  hasSendScope,
  isGmailConfigured,
  randomToken,
  revokeToken,
} from "@/lib/gmail/oauth";

const ENV = {
  GOOGLE_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "client-secret",
  GOOGLE_GMAIL_REDIRECT_URI: "http://localhost:3000/api/gmail/callback",
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
};

beforeEach(() => {
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());

const idToken = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;

describe("Gmail OAuth request", () => {
  it("asks only for the send scope and identity, offline, with PKCE", async () => {
    const challenge = await codeChallenge("verifier-".repeat(6));
    const url = new URL(buildGmailAuthUrl("state-value", challenge));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const p = url.searchParams;
    expect(p.get("scope")).toBe(`${GMAIL_SEND_SCOPE} openid email`);
    expect(p.get("access_type")).toBe("offline");
    expect(p.get("prompt")).toBe("consent");
    expect(p.get("state")).toBe("state-value");
    expect(p.get("code_challenge")).toBe(challenge);
    expect(p.get("code_challenge_method")).toBe("S256");
    expect(p.get("redirect_uri")).toBe(ENV.GOOGLE_GMAIL_REDIRECT_URI);
    expect(p.has("include_granted_scopes")).toBe(false);
    expect(url.toString()).not.toContain("gmail.readonly");
  });

  it("computes the S256 challenge and random values", async () => {
    const verifier = randomToken(48);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(await codeChallenge(verifier)).toBe(createHash("sha256").update(verifier).digest("base64url"));
    expect(randomToken()).not.toBe(randomToken());
  });

  it("is configured only with the client, the redirect and the encryption key", () => {
    expect(isGmailConfigured()).toBe(true);
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", "");
    expect(isGmailConfigured()).toBe(false);
  });
});

describe("Google responses", () => {
  it("reads granted scopes and requires the send scope", () => {
    const scopes = grantedScopes(`openid ${GMAIL_SEND_SCOPE}  email openid`);
    expect(scopes).toEqual([GMAIL_SEND_SCOPE, "email", "openid"].sort());
    expect(hasSendScope(scopes)).toBe(true);
    expect(hasSendScope(grantedScopes("openid email"))).toBe(false);
    expect(grantedScopes(undefined)).toEqual([]);
  });

  it("reads a verified email from the id token", () => {
    expect(emailFromIdToken(idToken({ email: "Asha@Gmail.com", email_verified: true }))).toBe(
      "asha@gmail.com",
    );
    expect(emailFromIdToken(idToken({ email: "a@gmail.com", email_verified: false }))).toBeNull();
    expect(emailFromIdToken("not-a-jwt")).toBeNull();
    expect(emailFromIdToken(undefined)).toBeNull();
  });

  it("exchanges the code with the PKCE verifier and fails safely", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = new URLSearchParams(init?.body as URLSearchParams);
      expect(body.get("code_verifier")).toBe("the-verifier");
      expect(body.get("grant_type")).toBe("authorization_code");
      return new Response(
        JSON.stringify({ access_token: "a", refresh_token: "r", expires_in: 3600, scope: "" }),
      );
    });
    await expect(exchangeCode("code", "the-verifier", fetchImpl as typeof fetch)).resolves.toMatchObject({
      refresh_token: "r",
    });
    const bad = vi.fn(async () => new Response("{}", { status: 400 }));
    await expect(exchangeCode("code", "v", bad as typeof fetch)).rejects.toMatchObject({
      code: "PROVIDER_FAILED",
    });
    const down = vi.fn(async () => {
      throw new TypeError("network");
    });
    await expect(exchangeCode("code", "v", down as typeof fetch)).rejects.toMatchObject({
      code: "PROVIDER_FAILED",
    });
  });

  it("revokes in the request body and treats an already revoked token as revoked", async () => {
    const seen: string[] = [];
    const answer = (status: number) =>
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        seen.push(String(url));
        expect(new URLSearchParams(init?.body as URLSearchParams).get("token")).toBe("secret-token");
        return new Response("", { status });
      }) as unknown as typeof fetch;
    expect(await revokeToken("secret-token", answer(200))).toBe("revoked");
    expect(await revokeToken("secret-token", answer(400))).toBe("revoked");
    expect(await revokeToken("secret-token", answer(503))).toBe("failed");
    expect(seen.every((u) => !u.includes("secret-token"))).toBe(true);
    const down = vi.fn(async () => {
      throw new TypeError("network");
    }) as unknown as typeof fetch;
    expect(await revokeToken("secret-token", down)).toBe("failed");
  });
});

describe("connect state cookie", () => {
  const userId = randomUUID();
  const value = { state: randomToken(), verifier: randomToken(48), userId, expiresAt: 2_000 };

  it("round-trips and rejects tampered or malformed cookies", () => {
    expect(decodeConnectState(encodeConnectState(value))).toEqual(value);
    expect(decodeConnectState("garbage")).toBeNull();
    expect(decodeConnectState(undefined)).toBeNull();
    const tampered = Buffer.from(JSON.stringify({ ...value, userId: "nope" })).toString("base64url");
    expect(decodeConnectState(tampered)).toBeNull();
  });

  it("accepts only the same state, the same user and an unexpired cookie", () => {
    expect(checkCallbackState(value, { state: value.state, userId, now: 1_000 })).toBeNull();
    expect(checkCallbackState(null, { state: value.state, userId, now: 1_000 })).toBe("missing");
    expect(checkCallbackState(value, { state: null, userId, now: 1_000 })).toBe("missing");
    expect(checkCallbackState(value, { state: value.state, userId, now: 3_000 })).toBe("expired");
    expect(checkCallbackState(value, { state: randomToken(), userId, now: 1_000 })).toBe("mismatch");
    expect(checkCallbackState(value, { state: value.state, userId: randomUUID(), now: 1_000 })).toBe(
      "mismatch",
    );
    expect(sameString("abc", "abc")).toBe(true);
    expect(sameString("abc", "abd")).toBe(false);
    expect(sameString("abc", "ab")).toBe(false);
  });

  it("maps only known results to messages", () => {
    expect(parseGmailResult("connected")).toBe("connected");
    expect(parseGmailResult("toString")).toBeNull();
    expect(parseGmailResult("<script>")).toBeNull();
    expect(GMAIL_RESULTS.scope_missing.tone).toBe("error");
  });
});
