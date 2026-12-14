// GENERATED from src/lib/contacts/types.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { EmailStatus } from "./domain.ts";

export interface FoundContact {
  fullName?: string;
  title?: string;
  email: string;
  emailStatus: EmailStatus;
  source: string; // provider id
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
}
