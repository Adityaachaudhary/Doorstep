// GENERATED from src/lib/gmail/crypto.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { base64ToBytes, base64UrlToBytes, bytesToBase64Url } from "./base64.ts";
import { AppError } from "./errors.ts";

/**
 * AES-256-GCM token encryption with Web Crypto (works on Node, Deno and Workers).
 * Format: v1.<iv base64url>.<ciphertext base64url>. Never log decrypted tokens.
 */

async function importKey(base64Key: string): Promise<CryptoKey> {
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = base64ToBytes(base64Key);
  } catch {
    raw = new Uint8Array(0);
  }
  if (raw.length !== 32) {
    throw new AppError("INTERNAL", "TOKEN_ENCRYPTION_KEY must be 32 bytes encoded as base64.");
  }
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptToken(plain: string, base64Key: string): Promise<string> {
  const key = await importKey(base64Key);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
  return `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipher))}`;
}

export async function decryptToken(payload: string, base64Key: string): Promise<string> {
  const [version, ivPart, dataPart] = payload.split(".");
  if (version !== "v1" || !ivPart || !dataPart) {
    throw new AppError("INTERNAL", "Stored token has an unknown format.");
  }
  const key = await importKey(base64Key);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlToBytes(ivPart) },
      key,
      base64UrlToBytes(dataPart),
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new AppError("INTERNAL", "Stored token could not be decrypted.");
  }
}
