/** Accepts https://www.linkedin.com/in/<slug>/ (also country subdomains such as in.linkedin.com). */
export function parseLinkedInProfileUrl(
  input: string,
): { ok: true; url: string; slug: string } | { ok: false } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false };
  }
  if (url.protocol !== "https:") return { ok: false };
  const host = url.hostname.toLowerCase();
  if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) return { ok: false };
  const match = url.pathname.match(/^\/in\/([^/]+)\/?$/);
  const slug = match?.[1];
  if (!slug) return { ok: false };
  return { ok: true, url: `https://www.linkedin.com/in/${slug}`, slug: decodeURIComponent(slug) };
}
