import { neon } from "@neondatabase/serverless";
import { firstDayShown, type VisitRows } from "../visits/stats";
import type { Visit } from "../visits/visit";

/** The statements of db/migrations/003_visit_counter.sql. A test keeps the two in step. */
export const VISITS_MIGRATION: readonly string[] = [
  `create table if not exists public.visit_pages (
  day date not null,
  path text not null,
  views integer not null default 0,
  primary key (day, path)
)`,
  `create table if not exists public.visit_days (
  day date primary key,
  visitors integer not null default 0
)`,
  `create table if not exists public.visit_hashes (
  day date not null,
  hash text not null,
  views integer not null default 1,
  primary key (day, hash)
)`,
  `alter table public.visit_pages enable row level security`,
  `alter table public.visit_days enable row level security`,
  `alter table public.visit_hashes enable row level security`,
];

/** Two first visits at once would otherwise race to create the same table. */
const ONE_AT_A_TIME = "select pg_advisory_xact_lock(hashtext('bramstead.visits'))";

/** Beyond this many pages in a day, one visitor's reloads are no longer counted. */
export const DAILY_VIEWS_PER_VISITOR = 200;

/**
 * One statement, so a visit is counted whole or not at all. Hashes serve only
 * to tell a new visitor from a returning one, so those from before yesterday go.
 */
export const RECORD_VISIT = `
  with expired as (
    delete from public.visit_hashes where day < $1::date - 1
  ), seen as (
    insert into public.visit_hashes as h (day, hash) values ($1::date, $3::text)
    on conflict (day, hash) do update set views = h.views + 1 where h.views < ${DAILY_VIEWS_PER_VISITOR}
    returning h.views
  ), page as (
    insert into public.visit_pages as p (day, path, views)
    select $1::date, $2::text, 1 from seen
    on conflict (day, path) do update set views = p.views + 1
  )
  insert into public.visit_days as d (day, visitors)
  select $1::date, case when views = 1 then 1 else 0 end from seen
  on conflict (day) do update set visitors = d.visitors + excluded.visitors`;

export const READ_VISITS = `
  select json_build_object(
    'since', (select min(day) from public.visit_days),
    'days', (
      select coalesce(json_agg(json_build_object('day', day, 'visitors', visitors)), '[]')
      from public.visit_days where day >= $1::date
    ),
    'pages', (
      select coalesce(json_agg(json_build_object('day', day, 'path', path, 'views', views)), '[]')
      from public.visit_pages where day >= $1::date
    )
  ) as visits`;

/** Postgres's code for a table that does not exist. */
const isMissingTable = (error: unknown) => (error as { code?: unknown } | null)?.code === "42P01";

/** Counts a visit, creating the tables first if this is the first one ever. */
export async function recordVisit(url: string, { day, path, hash }: Visit): Promise<void> {
  const sql = neon(url);
  const record = () => sql.query(RECORD_VISIT, [day, path, hash]);
  try {
    await record();
  } catch (error) {
    if (!isMissingTable(error)) throw error;
    await sql.transaction([ONE_AT_A_TIME, ...VISITS_MIGRATION].map((statement) => sql.query(statement)));
    await record();
  }
}

/** Only reads. Before the first visit there are no tables, which is the same as no visits. */
export async function loadVisits(url: string, today: string): Promise<VisitRows> {
  try {
    const [row] = await neon(url).query(READ_VISITS, [firstDayShown(today)]);
    return row?.visits as VisitRows;
  } catch (error) {
    if (isMissingTable(error)) return { since: null, days: [], pages: [] };
    throw error;
  }
}
