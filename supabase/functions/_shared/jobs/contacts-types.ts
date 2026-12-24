// GENERATED from src/lib/contacts/types.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { EmailStatus } from "./domain.ts";

/** Who a contact is, in the order Doorstep prefers to write to them (task T36). */
export type ContactRoleKind = "founder" | "leader" | "hiring" | "generic";

export interface FoundContact {
  fullName?: string;
  title?: string;
  email: string;
  emailStatus: EmailStatus;
  source: string; // provider id
  roleKind?: ContactRoleKind;
  /** When the provider last verified the address (ISO date or time); absent when it was not verified. */
  verifiedAt?: string;
  /** The public page or service the address was found on, shown in the draft editor. */
  foundFrom?: string;
}

/** Provider use during one lookup run, as counts only (never addresses or keys). */
export interface FinderStats {
  requests: number;
  creditsUsed: number;
}

export interface EmailFinder {
  id: string;
  findContacts(input: {
    companyName: string;
    companyDomain?: string;
    roleHints?: string[];
    /** Aborted when the lookup takes longer than `CONTACTS.providerTimeoutMs`. */
    signal?: AbortSignal;
  }): Promise<FoundContact[]>;
  /** Optional running totals since the finder was created. */
  stats?(): FinderStats;
}
