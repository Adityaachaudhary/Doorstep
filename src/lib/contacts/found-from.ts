/**
 * How the draft editor names where a contact's address came from (task T36). Only http(s) pages become
 * links (the database also allows only these); the label is the host and path, without the query string.
 */
export function describeFoundFrom(value: string | null | undefined): { label: string; href?: string } | null {
  if (!value) return null;
  if (value === "hunter.io") return { label: "Hunter (no public page recorded)" };
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const path = url.pathname === "/" ? "" : url.pathname;
    const label = `${url.hostname}${path}`;
    return { label: label.length > 60 ? `${label.slice(0, 57)}...` : label, href: url.toString() };
  } catch {
    return null;
  }
}
