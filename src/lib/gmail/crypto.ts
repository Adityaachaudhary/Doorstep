import { AppError } from "@/lib/errors";

/**
 * AES-256-GCM token encryption with Web Crypto (works on Node, Deno and Workers).
 * Format: v1.<iv base64url>.<ciphertext base64url>. Never log decrypted tokens.
 */

const b64url = {
  encode(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString("base64url");
  },
  decode(text: string): Uint8Array<ArrayBuffer> {
    const buf = Buffer.from(text, "base64url");
    return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  },
};

async function importKey(base64Key: string): Promise<CryptoKey> {
  const raw = Buffer.from(base64Key, "base64");
  if (raw.length !== 32) {
    throw new AppError("INTERNAL", "TOKEN_ENCRYPTION_KEY must be 32 bytes encoded as base64.");
  }
  const bytes = new Uint8Array(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
  );
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptToken(plain: string, base64Key: string): Promise<string> {
  const key = await importKey(base64Key);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
  return `v1.${b64url.encode(iv)}.${b64url.encode(new Uint8Array(cipher))}`;
}

export async function decryptToken(payload: string, base64Key: string): Promise<string> {
  const [version, ivPart, dataPart] = payload.split(".");
  if (version !== "v1" || !ivPart || !dataPart) {
    throw new AppError("INTERNAL", "Stored token has an unknown format.");
  }
  const key = await importKey(base64Key);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64url.decode(ivPart) },
      key,
      b64url.decode(dataPart),
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new AppError("INTERNAL", "Stored token could not be decrypted.");
  }
}
