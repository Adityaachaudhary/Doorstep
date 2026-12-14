import "server-only";
import { z } from "zod";

/** Keyset position after the last row of a page (job_feed's `next`). */
const cursorSchema = z.object({
  score: z.string().regex(/^-?\d{1,4}(\.\d{1,30})?$/),
  posted_at: z.string().max(40).nullable(),
  job_id: z.string().uuid(),
});
export type FeedCursor = z.infer<typeof cursorSchema>;

export function encodeCursor(cursor: FeedCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

/** Null for anything that is not a cursor this app made, so a bad value just starts from the top. */
export function decodeCursor(value: unknown): FeedCursor | null {
  if (typeof value !== "string" || value.length > 300) return null;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    if (!parsed.success) return null;
    if (parsed.data.posted_at !== null && Number.isNaN(Date.parse(parsed.data.posted_at))) return null;
    return parsed.data;
  } catch {
    return null;
  }
}
