// GENERATED from src/lib/sponsors/import.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Reads the public visa sponsorship files (task T43, D-070) into rows for import_sponsor_employers. Plain
 * TypeScript with no packages, so the import command in worker/ can run it on Node directly.
 *
 * Sources and the columns used (other columns, including addresses and tax ids, are never read):
 * - uk_register: GOV.UK "Register of licensed sponsors: workers" CSV. "Organisation Name" and "Route"; only
 *   the Skilled Worker, Scale-up and Global Business Mobility routes count.
 * - us_dol_lca: US Department of Labor H-1B (LCA) disclosure data saved as CSV. "EMPLOYER_NAME",
 *   "CASE_STATUS" (Certified only), "VISA_CLASS" (H-1B only) and "DECISION_DATE".
 * - us_uscis_hub: USCIS H-1B Employer Data Hub CSV. "Employer (Petitioner) Name", "Fiscal Year" and the
 *   approval counts.
 */

export type SponsorSource = "uk_register" | "us_dol_lca" | "us_uscis_hub";

export const SPONSOR_SOURCES: Record<
  SponsorSource,
  { country: "US" | "GB"; dropMissing: boolean; label: string }
> = {
  uk_register: { country: "GB", dropMissing: true, label: "UK register of licensed sponsors" },
  us_dol_lca: { country: "US", dropMissing: false, label: "US Department of Labor H-1B disclosure data" },
  us_uscis_hub: { country: "US", dropMissing: false, label: "USCIS H-1B Employer Data Hub" },
};

export interface SponsorRow {
  name: string;
  filings: number;
  /** yyyy-mm-dd: the newest record for this employer in the file. */
  last_seen: string;
}

/** Streaming CSV reader (RFC 4180: quoted fields, doubled quotes, CRLF or LF). push() returns finished rows. */
export class CsvReader {
  private field = "";
  private row: string[] = [];
  private quoted = false;
  private afterQuote = false;
  private started = false;

  push(chunk: string): string[][] {
    const rows: string[][] = [];
    let text = chunk;
    if (!this.started) {
      this.started = true;
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i]!;
      if (this.quoted) {
        if (c === '"') {
          this.quoted = false;
          this.afterQuote = true;
        } else {
          this.field += c;
        }
        continue;
      }
      if (c === '"') {
        if (this.afterQuote) this.field += '"';
        this.quoted = true;
        this.afterQuote = false;
        continue;
      }
      this.afterQuote = false;
      if (c === ",") {
        this.row.push(this.field);
        this.field = "";
      } else if (c === "\n") {
        this.row.push(this.field.endsWith("\r") ? this.field.slice(0, -1) : this.field);
        rows.push(this.row);
        this.row = [];
        this.field = "";
      } else {
        this.field += c;
      }
    }
    return rows;
  }

  end(): string[][] {
    if (this.field === "" && this.row.length === 0) return [];
    this.row.push(this.field.endsWith("\r") ? this.field.slice(0, -1) : this.field);
    const last = this.row;
    this.row = [];
    this.field = "";
    return [last];
  }
}

const key = (h: string) => h.replace(/\s+/g, " ").trim().toLowerCase();

const COLUMNS: Record<SponsorSource, string[]> = {
  uk_register: ["organisation name", "route"],
  us_dol_lca: ["employer_name", "case_status", "visa_class", "decision_date"],
  us_uscis_hub: ["employer (petitioner) name", "fiscal year"],
};

/** Which source a header row belongs to, or null when it is none of them. */
export function detectSource(header: string[]): SponsorSource | null {
  const names = new Set(header.map(key));
  for (const source of Object.keys(COLUMNS) as SponsorSource[]) {
    if (COLUMNS[source].every((c) => names.has(c))) return source;
  }
  return null;
}

const UK_ROUTES = /skilled worker|scale-up|global business mobility/i;

function isoDate(value: string | undefined): string | null {
  const v = (value ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v);
  if (m) return `${m[3]}-${m[1]!.padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
  return null;
}

const count = (value: string | undefined) => {
  const n = Number.parseInt((value ?? "").replace(/[^0-9]/g, ""), 10);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Turns the data rows of one file into one row per employer name (exact name, case and spacing ignored; the
 * database then groups names by its normalized key). Rows that do not count are skipped.
 */
export class SponsorCollector {
  readonly source: SponsorSource;
  private readonly today: string;
  private readonly index: Map<string, number>;
  private readonly rows = new Map<string, SponsorRow>();
  skipped = 0;

  constructor(
    source: SponsorSource,
    header: string[],
    today: string = new Date().toISOString().slice(0, 10),
  ) {
    this.source = source;
    this.today = today;
    this.index = new Map(header.map((h, i) => [key(h), i]));
    for (const c of COLUMNS[source]) if (!this.index.has(c)) throw new Error(`Missing column "${c}"`);
  }

  private get(record: string[], column: string): string | undefined {
    const i = this.index.get(column);
    return i === undefined ? undefined : record[i];
  }

  add(record: string[]): void {
    let name: string | undefined;
    let filings = 1;
    let seen: string | null = this.today;
    if (this.source === "uk_register") {
      name = this.get(record, "organisation name");
      if (!UK_ROUTES.test(this.get(record, "route") ?? "")) name = undefined;
    } else if (this.source === "us_dol_lca") {
      name = this.get(record, "employer_name");
      const certified = (this.get(record, "case_status") ?? "").trim().toLowerCase() === "certified";
      const h1b = /^h-?1b/i.test((this.get(record, "visa_class") ?? "").trim());
      if (!certified || !h1b) name = undefined;
      seen = isoDate(this.get(record, "decision_date"));
    } else {
      name = this.get(record, "employer (petitioner) name");
      filings = count(this.get(record, "initial approval")) + count(this.get(record, "continuing approval"));
      const year = count(this.get(record, "fiscal year"));
      // A fiscal year ends on 30 September.
      seen = year >= 2000 && year <= 2100 ? `${year}-09-30` : null;
      if (filings === 0) name = undefined;
    }
    const clean = (name ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!clean || !seen) {
      this.skipped += 1;
      return;
    }
    if (seen > this.today) seen = this.today;
    const k = clean.toLowerCase();
    const row = this.rows.get(k);
    if (row) {
      row.filings += filings;
      if (seen > row.last_seen) row.last_seen = seen;
    } else {
      this.rows.set(k, { name: clean, filings, last_seen: seen });
    }
  }

  result(): SponsorRow[] {
    return [...this.rows.values()];
  }
}
