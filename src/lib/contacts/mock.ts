import { sha256Hex } from "@/lib/jobs-sources/normalize";
import type { EmailFinder, FoundContact } from "./types";

/**
 * Development provider. Deterministic: about two thirds of companies get one valid contact and the rest
 * get none, so both job categories appear. Uses the reserved ".example" domain, so nothing is ever sent
 * to a real person. The real provider is a placeholder (docs/PRD.md section 14).
 */
export const mockEmailFinder: EmailFinder = {
  id: "mock",
  async findContacts({ companyName, companyDomain }): Promise<FoundContact[]> {
    const hash = await sha256Hex(companyName.toLowerCase());
    const bucket = parseInt(hash.slice(0, 4), 16) % 3;
    if (bucket === 0) return [];
    const domain = companyDomain ?? `${companyName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.example`;
    const names = [
      { fullName: "Priya Nair", title: "Head of Product" },
      { fullName: "Daniel Okafor", title: "Engineering Manager" },
      { fullName: "Mei Tanaka", title: "Talent Partner" },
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
