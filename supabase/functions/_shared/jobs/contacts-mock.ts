// GENERATED from src/lib/contacts/mock.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { sha256Hex } from "./normalize.ts";
import type { EmailFinder, FoundContact } from "./contacts-types.ts";

/** Reserved top-level domain (RFC 2606): mail to it can never reach anyone. */
export const MOCK_EMAIL_TLD = ".example";

/** "stripe.com" or "Acme Labs" -> "stripe-com.example" or "acme-labs.example". */
export function mockDomainFor(companyName: string, companyDomain?: string): string {
  const base = (companyDomain || companyName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${base || "company"}${MOCK_EMAIL_TLD}`;
}

/**
 * Development provider. Deterministic: about a third of companies get a valid contact, a third a risky
 * one and a third none, so both job categories appear. Every address is on the reserved ".example"
 * domain, also when the company's real domain is known, so nothing can ever be sent to a real person.
 * The real provider is a placeholder (docs/PRD.md section 14, `placeholder.ts`).
 */
export const mockEmailFinder: EmailFinder = {
  id: "mock",
  async findContacts({ companyName, companyDomain }): Promise<FoundContact[]> {
    const hash = await sha256Hex(companyName.toLowerCase());
    const bucket = parseInt(hash.slice(0, 4), 16) % 3;
    if (bucket === 0) return [];
    const domain = mockDomainFor(companyName, companyDomain);
    const names = [
      { fullName: "Priya Nair", title: "Head of Product", roleKind: "leader" as const },
      { fullName: "Daniel Okafor", title: "Engineering Manager", roleKind: "leader" as const },
      { fullName: "Mei Tanaka", title: "Talent Partner", roleKind: "hiring" as const },
    ];
    const pick = names[parseInt(hash.slice(4, 8), 16) % names.length]!;
    return [
      {
        ...pick,
        email: `${pick.fullName.split(" ")[0]!.toLowerCase()}@${domain}`,
        emailStatus: bucket === 1 ? "valid" : "risky",
        source: "mock",
      },
    ];
  },
};
