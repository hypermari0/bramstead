import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { VISITS_MIGRATION } from "../db/visits";
import { addDays, buildStats, firstDayShown, mondayOf, type VisitRows } from "./stats";
import { isBot, readVisit, visitDatabase, visitorHash } from "./visit";

const FIREFOX = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0";
const IP = "203.0.113.7";
const NOW = new Date("2026-12-26T23:59:00Z");
const ENV = { VERCEL_ENV: "production", DATABASE_URL: "postgres://user:password@db.example/town" };

const headers = (extra: Record<string, string> = {}) =>
  new Headers({ "user-agent": FIREFOX, "x-real-ip": IP, "sec-fetch-site": "same-origin", ...extra });

describe("what counts as a visit", () => {
  test("robots are told from browsers", () => {
    for (const robot of [
      null,
      "",
      "curl/8.7.1",
      "python-requests/2.32",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/131.0.0.0 Safari/537.36",
      "facebookexternalhit/1.1",
    ]) {
      assert.equal(isBot(robot), true, String(robot));
    }
    for (const browser of [
      FIREFOX,
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      // A make of telephone, not a robot.
      "Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    ]) {
      assert.equal(isBot(browser), false, browser);
    }
  });

  test("only the public pages can be reported", () => {
    for (const path of ["/", "/live", "/gazette"]) assert.equal(readVisit(headers(), path, ENV, NOW)?.path, path);
    for (const path of ["/stats", "/api/town", "/live/", "/LIVE", "", "'; drop table agents", "x".repeat(5000)]) {
      assert.equal(readVisit(headers(), path, ENV, NOW), null, path.slice(0, 40));
    }
  });

  test("robots, prefetches and other sites are ignored", () => {
    assert.equal(readVisit(headers({ "user-agent": "curl/8.7.1" }), "/", ENV, NOW), null);
    assert.equal(readVisit(headers({ "sec-purpose": "prefetch;prerender" }), "/", ENV, NOW), null);
    assert.equal(readVisit(headers({ "sec-fetch-site": "cross-site" }), "/", ENV, NOW), null);
  });

  test("nothing is recorded without a database, or outside production", () => {
    assert.equal(visitDatabase({}), null);
    assert.equal(visitDatabase({ VERCEL_ENV: "production" }), null);
    assert.equal(visitDatabase({ ...ENV, VERCEL_ENV: "preview" }), null);
    assert.equal(visitDatabase({ DATABASE_URL: ENV.DATABASE_URL }), null);
    assert.equal(visitDatabase(ENV), ENV.DATABASE_URL);
    assert.equal(readVisit(headers(), "/", {}, NOW), null);
  });
});

describe("the visitor hash", () => {
  test("a visit carries no address, browser or secret", () => {
    const visit = readVisit(headers(), "/live", ENV, NOW)!;
    assert.deepEqual(Object.keys(visit).sort(), ["day", "hash", "path"]);
    assert.equal(visit.day, "2026-12-26");
    assert.match(visit.hash, /^[0-9a-f]{64}$/);
    const stored = JSON.stringify(visit);
    for (const secret of [IP, "Firefox", "password"]) assert.ok(!stored.includes(secret));
  });

  test("it is steady within a day and changes with the day, person and salt", () => {
    const hash = visitorHash(IP, FIREFOX, "2026-12-26", "salt");
    assert.equal(visitorHash(IP, FIREFOX, "2026-12-26", "salt"), hash);
    assert.notEqual(visitorHash(IP, FIREFOX, "2026-12-27", "salt"), hash);
    assert.notEqual(visitorHash("203.0.113.8", FIREFOX, "2026-12-26", "salt"), hash);
    assert.notEqual(visitorHash(IP, FIREFOX, "2026-12-26", "pepper"), hash);
    const salted = readVisit(headers(), "/", { ...ENV, VISIT_SALT: "salt" }, NOW)!;
    assert.equal(salted.hash, hash);
  });
});

describe("the sums", () => {
  // 26 December 2026 is a Saturday.
  const TODAY = "2026-12-26";
  const rows: VisitRows = {
    since: "2026-11-01",
    days: [
      { day: TODAY, visitors: 2 },
      { day: "2026-12-21", visitors: 3 },
      { day: "2026-12-20", visitors: 4 },
      { day: "2026-12-19", visitors: 5 },
      { day: "2026-11-27", visitors: 6 },
      { day: "2026-11-26", visitors: 7 },
    ],
    pages: [
      { day: TODAY, path: "/", views: 3 },
      { day: TODAY, path: "/live", views: 10 },
      { day: "2026-12-21", path: "/live", views: 20 },
      { day: "2026-12-20", path: "/", views: 30 },
      { day: "2026-12-19", path: "/", views: 40 },
      { day: "2026-11-27", path: "/gazette", views: 50 },
      { day: "2026-11-26", path: "/gazette", views: 1000 },
    ],
  };
  const stats = buildStats(rows, TODAY);

  test("today, 7 days and 30 days include today and stop on time", () => {
    assert.deepEqual(stats.today, { views: 13, visitors: 2 });
    assert.deepEqual(stats.last7, { views: 63, visitors: 9 });
    assert.deepEqual(stats.last30, { views: 153, visitors: 20 });
  });

  test("the days run in order, with quiet ones at nought", () => {
    assert.equal(stats.daily.length, 30);
    assert.equal(stats.daily[0]!.day, "2026-11-27");
    assert.deepEqual(stats.daily.at(-1), { day: TODAY, views: 13, visitors: 2 });
    assert.deepEqual(stats.daily.at(-2), { day: "2026-12-25", views: 0, visitors: 0 });
  });

  test("weeks run Monday to Sunday", () => {
    assert.equal(mondayOf("2026-12-21"), "2026-12-21");
    assert.equal(mondayOf("2026-12-27"), "2026-12-21");
    assert.equal(mondayOf("2027-01-01"), "2026-12-28");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(stats.weekly.length, 12);
    assert.deepEqual(stats.weekly[0], { monday: "2026-12-21", views: 33, visitors: 5 });
    assert.deepEqual(stats.weekly[1], { monday: "2026-12-14", views: 70, visitors: 9 });
    assert.equal(stats.weekly.at(-1)!.monday, firstDayShown(TODAY));
    assert.ok(firstDayShown(TODAY) < stats.daily[0]!.day);
  });

  test("pages are ranked over the last 30 days only", () => {
    assert.deepEqual(stats.pages.map(({ path, views }) => [path, views]), [["/", 73], ["/gazette", 50], ["/live", 30]]);
  });

  test("an empty book gives noughts", () => {
    const empty = buildStats({ since: null, days: [], pages: [] }, TODAY);
    assert.deepEqual(empty.last30, { views: 0, visitors: 0 });
    assert.equal(empty.weekly.length, 12);
  });
});

test("the visit migration is the same in both places and only ever adds", async () => {
  const file = await readFile("db/migrations/003_visit_counter.sql", "utf8");
  for (const statement of VISITS_MIGRATION) {
    assert.ok(file.includes(`${statement};`), statement);
    assert.match(statement, /^create table if not exists|enable row level security$/);
  }
});
