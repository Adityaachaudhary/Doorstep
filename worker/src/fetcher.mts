import { SCRAPER } from "./shared/constants.mts";
import { SourceHttpError } from "./shared/http.mts";
import { ALLOW_ALL, DISALLOW_ALL, isAllowed, parseRobots, type RobotsRules } from "./robots.mts";

/**
 * The only way an adapter reaches the web (T29, rules.md section 17). GET only, https only, only the hosts the
 * adapter declared, robots.txt obeyed, an honest user agent, a pause between requests to one host, a size
 * cap, a timeout, and backoff on 429 and 503. Never sends cookies or credentials, so it cannot log in.
 * When a site blocks it (401, 403, 407, 451, repeated 429 or 503, a challenge page or a login wall) every
 * later request to that host in this run fails at once: the worker stops, it never works around a block.
 */

export const PRODUCT_TOKEN = "DoorstepBot";

export function workerUserAgent(contactUrl: string): string {
  return `${PRODUCT_TOKEN}/0.1 (job listings; +${contactUrl})`;
}

/** The site refused us. The run stops reading this source; the reason is safe to log. */
export class BlockedError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`blocked: ${reason}`);
    this.name = "BlockedError";
    this.reason = reason;
  }
}

/** The request breaks a rule before it is sent (wrong host, robots.txt, not https). Adapter bug or robots. */
export class RefusedError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`refused: ${reason}`);
    this.name = "RefusedError";
    this.reason = reason;
  }
}

export interface FetchedPage {
  url: string;
  status: number;
  text: string;
}

export interface PoliteFetcher {
  get(url: string, opts?: { accept?: "html" | "json" }): Promise<FetchedPage>;
}

export interface FetcherOptions {
  userAgent: string;
  /** Exact host names the adapter may read. */
  hosts: readonly string[];
  /** The adapter's pause between requests; never below SCRAPER.minDelayMs. */
  delayMs?: number;
  fetchImpl?: typeof fetch;
  /** Injected in tests. */
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}

const BLOCK_STATUSES = new Set([401, 403, 407, 451]);
const BACKOFF_STATUSES = new Set([429, 503]);
const LOGIN_PATH = /\/(login|log-in|signin|sign-in|sign_in|authwall|checkpoint|auth|session)(\/|$|\?)/i;
/**
 * Interstitial challenge pages name themselves in the title. The body is not searched: real job pages often
 * say "protected by reCAPTCHA" on their apply form.
 */
const CHALLENGE_TITLE =
  /<title[^>]*>[^<]*(just a moment|attention required|captcha|are you a robot|verify you are human|access denied|unusual traffic)[^<]*<\/title>/i;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function retryAfterMs(value: string | null, now: number): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}

/** Reads at most `limit` bytes; a longer body is refused rather than cut. */
async function readLimited(response: Response, limit: number): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    await response.body?.cancel().catch(() => undefined);
    throw new RefusedError("too_large");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new RefusedError("too_large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

export function createPoliteFetcher(options: FetcherOptions): PoliteFetcher {
  const doFetch = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const wait = options.wait ?? sleep;
  const hosts = new Set(options.hosts.map((h) => h.toLowerCase()));
  const baseDelay = Math.max(SCRAPER.minDelayMs, options.delayMs ?? SCRAPER.defaultDelayMs);
  const robotsByHost = new Map<string, RobotsRules>();
  const lastRequestAt = new Map<string, number>();
  const blocked = new Map<string, string>();

  function delayFor(host: string): number {
    const crawlDelay = robotsByHost.get(host)?.crawlDelayMs ?? 0;
    return Math.max(baseDelay, Math.min(crawlDelay, SCRAPER.maxCrawlDelayMs));
  }

  async function pace(host: string) {
    const last = lastRequestAt.get(host);
    if (last !== undefined) {
      const due = last + delayFor(host) - now();
      if (due > 0) await wait(due);
    }
    lastRequestAt.set(host, now());
  }

  async function send(url: URL, accept: string): Promise<Response> {
    await pace(url.hostname);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SCRAPER.timeoutMs);
    try {
      return await doFetch(url, {
        method: "GET",
        redirect: "follow",
        credentials: "omit",
        headers: { "User-Agent": options.userAgent, Accept: accept, "Accept-Language": "en" },
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) throw new RefusedError("timeout");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function block(host: string, reason: string): never {
    blocked.set(host, reason);
    throw new BlockedError(reason);
  }

  async function robotsFor(host: string): Promise<RobotsRules> {
    const cached = robotsByHost.get(host);
    if (cached) return cached;
    let rules: RobotsRules;
    try {
      const response = await send(new URL(`https://${host}/robots.txt`), "text/plain");
      if (BLOCK_STATUSES.has(response.status)) block(host, `robots_http_${response.status}`);
      if (response.ok)
        rules = parseRobots(await readLimited(response, SCRAPER.maxRobotsBytes), PRODUCT_TOKEN);
      // RFC 9309: a missing robots.txt (4xx) allows everything; an unreachable one (5xx) allows nothing.
      else rules = response.status >= 500 || response.status === 429 ? DISALLOW_ALL : ALLOW_ALL;
      if (!response.ok) await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      if (error instanceof BlockedError) throw error;
      rules = DISALLOW_ALL;
    }
    robotsByHost.set(host, rules);
    return rules;
  }

  return {
    async get(rawUrl, opts = {}) {
      let url: URL;
      try {
        url = new URL(rawUrl);
      } catch {
        throw new RefusedError("bad_url");
      }
      const host = url.hostname.toLowerCase();
      if (url.protocol !== "https:") throw new RefusedError("not_https");
      if (url.username || url.password) throw new RefusedError("credentials_in_url");
      if (!hosts.has(host)) throw new RefusedError("host_not_declared");
      const already = blocked.get(host);
      if (already) throw new BlockedError(already);

      const robots = await robotsFor(host);
      if (!isAllowed(robots, url.pathname + url.search)) throw new RefusedError("robots_txt");

      const accept = opts.accept === "json" ? "application/json" : "text/html,application/xhtml+xml";
      for (let attempt = 1; ; attempt++) {
        const response = await send(url, accept);
        const finalUrl = new URL(response.url || url.toString());

        if (BLOCK_STATUSES.has(response.status)) {
          await response.body?.cancel().catch(() => undefined);
          block(host, `http_${response.status}`);
        }
        if (
          finalUrl.hostname.toLowerCase() !== host ||
          LOGIN_PATH.test(finalUrl.pathname + finalUrl.search)
        ) {
          await response.body?.cancel().catch(() => undefined);
          // Sent to a login page or away from the public site: treat as a wall, never follow it.
          block(host, LOGIN_PATH.test(finalUrl.pathname) ? "login_wall" : "redirect_off_site");
        }
        if (response.headers.get("cf-mitigated") === "challenge") {
          await response.body?.cancel().catch(() => undefined);
          block(host, "challenge");
        }

        const retryable = BACKOFF_STATUSES.has(response.status) || response.status >= 500;
        if (retryable) {
          await response.body?.cancel().catch(() => undefined);
          const after = retryAfterMs(response.headers.get("retry-after"), now());
          if (after !== null && after > SCRAPER.maxRetryAfterMs) block(host, `http_${response.status}`);
          if (attempt >= SCRAPER.maxTries) {
            if (BACKOFF_STATUSES.has(response.status)) block(host, `http_${response.status}`);
            throw new SourceHttpError(response.status, host);
          }
          await wait(Math.max(after ?? 0, SCRAPER.retryBaseDelayMs * 2 ** (attempt - 1)));
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          throw new SourceHttpError(response.status, host);
        }

        const text = await readLimited(response, SCRAPER.maxResponseBytes);
        // A challenge page answered with 200. Only HTML pages are checked; JSON is data.
        if (opts.accept !== "json" && CHALLENGE_TITLE.test(text.slice(0, 20_000))) block(host, "challenge");
        return { url: finalUrl.toString(), status: response.status, text };
      }
    },
  };
}
