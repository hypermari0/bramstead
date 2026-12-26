import { COUNTED_PAGES } from "./pages";

/** What the database holds. Days are UTC, as YYYY-MM-DD. */
export interface VisitRows {
  /** The first day on record, or null before any visit. */
  since: string | null;
  days: { day: string; visitors: number }[];
  pages: { day: string; path: string; views: number }[];
}

export interface Count {
  views: number;
  /** Over more than one day this adds up daily figures, so a daily reader counts once for each day. */
  visitors: number;
}

export interface VisitStats {
  since: string | null;
  today: Count;
  last7: Count;
  last30: Count;
  /** Oldest first, and including days without a visit. */
  daily: (Count & { day: string })[];
  /** Newest first. Weeks start on Monday, and the first is still under way. */
  weekly: (Count & { monday: string })[];
  /** Over the last 30 days, most visited first. */
  pages: { path: string; label: string; views: number }[];
}

export const DAYS_SHOWN = 30;
export const WEEKS_SHOWN = 12;

export const dayOf = (time: Date): string => time.toISOString().slice(0, 10);

export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return dayOf(date);
}

export function mondayOf(day: string): string {
  return addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
}

/** The start of the oldest week shown, which is always earlier than the oldest day shown. */
export const firstDayShown = (today: string): string => addDays(mondayOf(today), -7 * (WEEKS_SHOWN - 1));

export function buildStats(rows: VisitRows, today: string): VisitStats {
  const byDay = new Map<string, Count>();
  const on = (day: string): Count => {
    const count = byDay.get(day) ?? { views: 0, visitors: 0 };
    byDay.set(day, count);
    return count;
  };
  for (const { day, visitors } of rows.days) on(day).visitors += visitors;
  for (const { day, views } of rows.pages) on(day).views += views;

  /** `length` days in a row, oldest first. */
  const run = (from: string, length: number) =>
    Array.from({ length }, (_, i) => {
      const day = addDays(from, i);
      return { day, views: 0, visitors: 0, ...byDay.get(day) };
    });
  const total = (counts: Count[]): Count => ({
    views: counts.reduce((sum, count) => sum + count.views, 0),
    visitors: counts.reduce((sum, count) => sum + count.visitors, 0),
  });

  const daily = run(addDays(today, 1 - DAYS_SHOWN), DAYS_SHOWN);
  const from = daily[0]!.day;
  return {
    since: rows.since,
    today: total(daily.slice(-1)),
    last7: total(daily.slice(-7)),
    last30: total(daily),
    daily,
    weekly: Array.from({ length: WEEKS_SHOWN }, (_, i) => {
      const monday = addDays(mondayOf(today), -7 * i);
      return { monday, ...total(run(monday, 7)) };
    }),
    pages: COUNTED_PAGES.map(({ path, label }) => ({
      path,
      label,
      views: rows.pages
        .filter((row) => row.path === path && row.day >= from && row.day <= today)
        .reduce((sum, row) => sum + row.views, 0),
    })).sort((a, b) => b.views - a.views),
  };
}
