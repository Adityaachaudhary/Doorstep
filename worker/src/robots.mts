/**
 * robots.txt (RFC 9309) for the scraper worker (T29). The worker obeys the rules for its own product token,
 * or the "*" group when none names it. Allow and Disallow paths support "*" and "$"; the longest match wins
 * and Allow wins a tie. Crawl-delay is not in the RFC but is honoured as a politeness hint.
 */

export interface RobotsRules {
  rules: { allow: boolean; pattern: string }[];
  crawlDelayMs?: number;
}

/** Allows everything: for a site with no robots.txt (a 404). */
export const ALLOW_ALL: RobotsRules = { rules: [] };
/** Allows nothing: for a robots.txt that could not be read (5xx, timeout). */
export const DISALLOW_ALL: RobotsRules = { rules: [{ allow: false, pattern: "/" }] };

interface Group {
  agents: string[];
  rules: { allow: boolean; pattern: string }[];
  crawlDelayMs?: number;
}

export function parseRobots(text: string, productToken: string): RobotsRules {
  const token = productToken.toLowerCase();
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      // An empty Disallow allows everything; an empty Allow says nothing.
      if (value) current.rules.push({ allow: key === "allow", pattern: value });
    } else if (key === "crawl-delay") {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) current.crawlDelayMs = Math.round(seconds * 1000);
    }
  }

  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && token.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules);
  const delays = chosen.map((g) => g.crawlDelayMs).filter((d): d is number => d !== undefined);
  return { rules, crawlDelayMs: delays.length ? Math.max(...delays) : undefined };
}

function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

/** `pathAndQuery` is the URL path plus its query, for example "/jobs?page=2". */
export function isAllowed(robots: RobotsRules, pathAndQuery: string): boolean {
  let best: { allow: boolean; length: number } | null = null;
  for (const rule of robots.rules) {
    if (!patternToRegExp(rule.pattern).test(pathAndQuery)) continue;
    const length = rule.pattern.length;
    if (!best || length > best.length || (length === best.length && rule.allow)) {
      best = { allow: rule.allow, length };
    }
  }
  return best ? best.allow : true;
}
