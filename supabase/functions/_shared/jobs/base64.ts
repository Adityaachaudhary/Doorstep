// GENERATED from src/lib/base64.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Base64 helpers on Web APIs only (btoa, atob, TextEncoder), so the same code runs in Node and in the Deno
 * Edge Functions, where Buffer is not a global.
 */

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(text: string): Uint8Array<ArrayBuffer> {
  const normal = text.replace(/-/g, "+").replace(/_/g, "/");
  return base64ToBytes(normal + "=".repeat((4 - (normal.length % 4)) % 4));
}

export const utf8ToBase64 = (text: string) => bytesToBase64(new TextEncoder().encode(text));
export const utf8ToBase64Url = (text: string) => bytesToBase64Url(new TextEncoder().encode(text));
