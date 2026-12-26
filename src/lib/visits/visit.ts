import { createHmac } from "node:crypto";
import { isCounted } from "./pages";
import { dayOf } from "./stats";

export interface Visit {
  /** UTC, as YYYY-MM-DD. */
  day: string;
  path: string;
  hash: string;
}

type Env = Record<string, string | undefined>;

const BOTS =
  /(?<!cu)bot|crawl|spider|slurp|scrape|preview|facebookexternalhit|whatsapp|headless|lighthouse|pagespeed|monitor|uptime|curl|wget|python|java\/|okhttp|axios|node-fetch|undici|go-http|libwww|httpclient|phantom|selenium|playwright|puppeteer/i;

/** Browsers all call themselves Mozilla. Anything that does not, or that owns up to being a robot, is one. */
export function isBot(userAgent: string | null): boolean {
  return !userAgent || !userAgent.startsWith("Mozilla/") || BOTS.test(userAgent);
}

/**
 * Tells one visitor from another within a day and no longer: the day is part of
 * the hash, so the same person has an unrelated one tomorrow. The key keeps
 * anyone who reads the table from finding an address by trying them all.
 */
export function visitorHash(ip: string, userAgent: string, day: string, salt: string): string {
  return createHmac("sha256", salt).update(JSON.stringify([day, ip, userAgent])).digest("hex");
}

/**
 * Where visits are recorded, or null where they are not. Previews and local
 * copies may hold the production connection string, so only the production
 * deployment counts.
 */
export function visitDatabase(env: Env): string | null {
  return env.VERCEL_ENV === "production" && env.DATABASE_URL ? env.DATABASE_URL : null;
}

/** The visit a request reports, or null when it should not be counted. */
export function readVisit(headers: Headers, path: string, env: Env, now: Date): Visit | null {
  // Without a salt of its own the hash is keyed with the connection string, which is secret too.
  const salt = env.VISIT_SALT || env.DATABASE_URL;
  if (!salt || !isCounted(path)) return null;
  const userAgent = headers.get("user-agent");
  if (!userAgent || isBot(userAgent)) return null;
  if ((headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin") return null;
  if (/prefetch|prerender/i.test(headers.get("sec-purpose") ?? headers.get("purpose") ?? "")) return null;
  const ip = headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const day = dayOf(now);
  return { day, path, hash: visitorHash(ip, userAgent, day, salt) };
}
