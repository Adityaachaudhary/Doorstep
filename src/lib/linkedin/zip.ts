/**
 * Minimal ZIP reader for the LinkedIn data export (task T10). Reads only the entries asked for, so the rest
 * of the archive (messages, connections) is never decompressed. Uses the web-standard DecompressionStream,
 * which Node, Vercel and Cloudflare Workers all provide, so no extra library is needed.
 *
 * Limits: no ZIP64, no encryption, stored (0) and deflate (8) entries only. Each entry's output is capped
 * so a crafted archive cannot exhaust memory.
 */

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

export class ZipError extends Error {}

interface Entry {
  name: string;
  method: number;
  flags: number;
  compressedSize: number;
  localOffset: number;
}

function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function findEndOfCentralDirectory(bytes: Uint8Array): number {
  const dv = view(bytes);
  // The record is 22 bytes plus a comment of up to 65535 bytes.
  const stop = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= stop; i--) {
    if (dv.getUint32(i, true) === EOCD_SIGNATURE) return i;
  }
  throw new ZipError("Not a ZIP archive.");
}

export function listZipEntries(bytes: Uint8Array): Entry[] {
  const dv = view(bytes);
  const eocd = findEndOfCentralDirectory(bytes);
  const count = dv.getUint16(eocd + 10, true);
  let offset = dv.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries: Entry[] = [];
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length || dv.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
      throw new ZipError("Damaged ZIP archive.");
    }
    const nameLength = dv.getUint16(offset + 28, true);
    const extraLength = dv.getUint16(offset + 30, true);
    const commentLength = dv.getUint16(offset + 32, true);
    entries.push({
      flags: dv.getUint16(offset + 8, true),
      method: dv.getUint16(offset + 10, true),
      compressedSize: dv.getUint32(offset + 20, true),
      localOffset: dv.getUint32(offset + 42, true),
      name: decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength)),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ZipError("A file in the archive is too large.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

export async function readZipEntry(bytes: Uint8Array, entry: Entry, maxBytes: number): Promise<Uint8Array> {
  if (entry.flags & 0x1) throw new ZipError("Encrypted archives are not supported.");
  const dv = view(bytes);
  const at = entry.localOffset;
  if (at + 30 > bytes.length || dv.getUint32(at, true) !== LOCAL_SIGNATURE) {
    throw new ZipError("Damaged ZIP archive.");
  }
  const start = at + 30 + dv.getUint16(at + 26, true) + dv.getUint16(at + 28, true);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) {
    if (data.byteLength > maxBytes) throw new ZipError("A file in the archive is too large.");
    return data;
  }
  if (entry.method === 8) return inflateRaw(data, maxBytes);
  throw new ZipError("Unsupported compression in the archive.");
}

/** Reads the named files (matched by file name, any folder, case-insensitive). Missing names are skipped. */
export async function readZipFiles(
  bytes: Uint8Array,
  names: readonly string[],
  maxBytesPerFile: number,
): Promise<Map<string, string>> {
  const wanted = new Map(names.map((n) => [n.toLowerCase(), n]));
  const decoder = new TextDecoder();
  const out = new Map<string, string>();
  for (const entry of listZipEntries(bytes)) {
    const base = entry.name.split("/").pop()?.toLowerCase() ?? "";
    const name = wanted.get(base);
    if (!name || out.has(name)) continue;
    out.set(name, decoder.decode(await readZipEntry(bytes, entry, maxBytesPerFile)));
  }
  return out;
}
