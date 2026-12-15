import type { ActionResult } from "@/lib/errors";
import { createClient } from "@/lib/supabase/client";

/** Browser half of a direct upload (D-056). The server actions own every check; this only moves the bytes. */

export interface UploadTicketLike {
  path: string;
  token: string;
  contentType: string;
}

export const UPLOAD_FAILED = "Your file was not uploaded. Check your connection and try again.";

/**
 * Start (server) -> upload straight to Storage (browser) -> finish (server). Returns the finish result, or a
 * failure from whichever step stopped.
 */
export async function uploadDirect<T>(
  file: File,
  start: (request: { fileName: string; size: number }) => Promise<ActionResult<UploadTicketLike>>,
  finish: (input: { path: string; fileName: string }) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  const ticket = await start({ fileName: file.name, size: file.size });
  if (!ticket.ok) return ticket;
  const { path, token, contentType } = ticket.data;
  try {
    const { error } = await createClient()
      .storage.from("documents")
      // storage-js sends a Blob's own type and ignores the contentType option, and browsers report CSV and
      // ZIP files differently (Windows: application/vnd.ms-excel, application/x-zip-compressed). Re-label the
      // bytes with the type the server chose, which the bucket accepts. slice() does not copy the file.
      .uploadToSignedUrl(path, token, file.slice(0, file.size, contentType), { contentType, upsert: false });
    if (error) return { ok: false, error: { code: "INTERNAL", message: UPLOAD_FAILED } };
  } catch {
    return { ok: false, error: { code: "INTERNAL", message: UPLOAD_FAILED } };
  }
  return finish({ path, fileName: file.name });
}
