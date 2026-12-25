import { neon } from "@neondatabase/serverless";

/**
 * Schema changes made after 001_bramstead_schema.sql, as statements that are
 * safe to run any number of times against a live town. Nothing is dropped and
 * no row is rewritten: new columns arrive with defaults, and commit_tick keeps
 * the stored value of any field a payload leaves out, so a worker still
 * running older code can go on saving ticks.
 *
 * db/migrations/002_social_memory.sql holds the same statements for reading
 * and for running by hand. A test keeps the two in step.
 */
export const SOCIAL_MIGRATION: readonly string[] = [
  `alter table public.agents add column if not exists memories jsonb not null default '[]'`,
  `alter table public.agents add column if not exists intention jsonb`,
  `alter table public.world_state add column if not exists matters jsonb not null default '[]'`,
  `create or replace function public.commit_tick(expected_tick integer, payload jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  w public.world_state := jsonb_populate_record(null::public.world_state, payload -> 'world');
begin
  update public.world_state
     set tick = w.tick, day = w.day, phase = w.phase, date_label = w.date_label,
         treasury = w.treasury, bonds = w.bonds, mind = w.mind,
         matters = case when (payload -> 'world') ? 'matters' then coalesce(w.matters, '[]'::jsonb) else matters end,
         updated_at = now()
   where id = 1 and tick = expected_tick;
  if not found then
    raise exception 'The town is no longer at tick %', expected_tick using errcode = '40001';
  end if;

  update public.agents a
     set profession = n.profession, location_id = n.location_id, status = n.status,
         pounds = n.pounds, debt = n.debt, credit_limit = n.credit_limit, energy = n.energy,
         inventory = n.inventory, relationships = n.relationships, thoughts = n.thoughts,
         recent_actions = n.recent_actions, discharge_tick = n.discharge_tick,
         bankruptcies = n.bankruptcies,
         memories = case when e.value ? 'memories' then coalesce(n.memories, '[]'::jsonb) else a.memories end,
         intention = case when e.value ? 'intention' then n.intention else a.intention end,
         updated_at = now()
    from jsonb_array_elements(payload -> 'agents') e
    cross join lateral jsonb_populate_record(null::public.agents, e.value) n
   where a.id = n.id;

  update public.market_prices m
     set price = n.price, previous_price = n.previous_price, day_open_price = n.day_open_price,
         stock = n.stock, history = n.history, last_swing_day = n.last_swing_day, updated_at = now()
    from jsonb_populate_recordset(null::public.market_prices, payload -> 'market') n
   where m.resource = n.resource;

  insert into public.events
    (id, tick, seq, day, type, location_id, agent_id, target_id, summary, data)
  select id, tick, seq, day, type, location_id, agent_id, target_id, summary, data
    from jsonb_populate_recordset(null::public.events, payload -> 'events');

  insert into public.conversations
    (id, tick, seq, day, location_id, speaker_id, listener_id, about_id, tone, message)
  select id, tick, seq, day, location_id, speaker_id, listener_id, about_id, tone, message
    from jsonb_populate_recordset(null::public.conversations, payload -> 'conversations');

  if jsonb_typeof(payload -> 'gazette') = 'object' then
    insert into public.gazette_editions
      (day, tick, date_label, headline, lead, articles, prices, notices)
    select day, tick, date_label, headline, lead, articles, prices, notices
      from jsonb_populate_record(null::public.gazette_editions, payload -> 'gazette');
  end if;

  return w.tick;
end
$$`,
  `revoke all on function public.commit_tick(integer, jsonb) from public`,
];

/** True when every change above is already in place, so the worker need not take any lock. */
export const SOCIAL_MIGRATION_DONE = `
  select
    exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'world_state' and column_name = 'matters'
    )
    and exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'agents' and column_name = 'intention'
    )
    and exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'commit_tick' and p.prosrc like '%memories%'
    ) as done`;

const applied = new Map<string, Promise<boolean>>();

/**
 * Brings the schema up to date, once per process. Returns true when it had
 * anything to change. All the statements run in one transaction.
 */
export function ensureSchema(url: string): Promise<boolean> {
  let pending = applied.get(url);
  if (!pending) {
    pending = (async () => {
      const sql = neon(url);
      const [row] = await sql.query(SOCIAL_MIGRATION_DONE);
      if (row?.done) return false;
      await sql.transaction(SOCIAL_MIGRATION.map((statement) => sql.query(statement)));
      return true;
    })();
    // A failed attempt is tried again on the next call rather than remembered.
    pending.catch(() => applied.delete(url));
    applied.set(url, pending);
  }
  return pending;
}
