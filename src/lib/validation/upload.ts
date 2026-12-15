import { z } from "zod";

/** Direct upload steps (D-056). Shapes only: the size, type and path rules live in lib/documents/upload. */

export const uploadRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  size: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export const uploadFinishSchema = z.object({
  path: z.string().min(1).max(300),
  fileName: z.string().max(255).default(""),
});
