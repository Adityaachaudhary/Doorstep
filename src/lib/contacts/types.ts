import type { EmailStatus } from "@/types/domain";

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
