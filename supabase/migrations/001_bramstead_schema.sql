-- Bramstead: schema, public read access and the worker's commit function.
--
-- Anyone may read every table. Only the service role, which the simulation
-- worker uses, may write.

create table public.locations (
  id           text primary key,
  name         text not null,
  short_name   text not null,
  trade        text not null,
  description  text not null,
  produces     text check (produces in ('coal', 'iron', 'cotton', 'beer')),
  market_goods text[] not null default '{}',
  map_x        integer not null,
  map_y        integer not null,
  links        jsonb not null default '[]'
);

create table public.agents (
  id             text primary key,
  name           text not null,
  profession     text not null,
  bio            text not null,
  personality    text[] not null default '{}',
  traits         jsonb not null,
  skills         jsonb not null default '{}',
  location_id    text not null references public.locations (id),
  status         text not null default 'active' check (status in ('active', 'bankrupt')),
  pounds         numeric(12, 2) not null check (pounds >= 0),
  debt           numeric(12, 2) not null default 0 check (debt >= 0),
  credit_limit   numeric(12, 2) not null check (credit_limit >= 0),
  energy         integer not null default 100 check (energy between 0 and 100),
  inventory      jsonb not null,
  relationships  jsonb not null default '{}',
  thoughts       jsonb not null default '[]',
  recent_actions jsonb not null default '[]',
  discharge_tick integer,
  bankruptcies   integer not null default 0,
  updated_at     timestamptz not null default now()
);

create table public.market_prices (
  resource       text primary key check (resource in ('coal', 'iron', 'cotton', 'beer')),
  price          numeric(12, 2) not null check (price > 0),
  previous_price numeric(12, 2) not null,
  day_open_price numeric(12, 2) not null,
  base_price     numeric(12, 2) not null,
  stock          integer not null check (stock >= 0),
  target_stock   integer not null check (target_stock > 0),
  history        jsonb not null default '[]',
  last_swing_day integer not null default 0,
  updated_at     timestamptz not null default now()
);

create table public.events (
  id          text primary key,
  tick        integer not null,
  seq         integer not null,
  day         integer not null,
  type        text not null,
  location_id text references public.locations (id),
  agent_id    text references public.agents (id),
  target_id   text references public.agents (id),
  summary     text not null,
  data        jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  unique (tick, seq)
);

create table public.conversations (
  id          text primary key,
  tick        integer not null,
  seq         integer not null,
  day         integer not null,
  location_id text not null references public.locations (id),
  speaker_id  text not null references public.agents (id),
  listener_id text not null references public.agents (id),
  about_id    text references public.agents (id),
  tone        text not null check (tone in ('friendly', 'neutral', 'hostile')),
  message     text not null,
  created_at  timestamptz not null default now(),
  unique (tick, seq)
);

create table public.gazette_editions (
  day        integer primary key,
  tick       integer not null,
  date_label text not null,
  headline   text not null,
  lead       text not null,
  articles   jsonb not null default '[]',
  prices     jsonb not null default '[]',
  notices    text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- One row. Its tick is what the site listens to and what guards against two
-- workers advancing the town at once.
create table public.world_state (
  id         smallint primary key default 1 check (id = 1),
  seed       integer not null,
  tick       integer not null default 0 check (tick >= 0),
  day        integer not null default 1,
  phase      text not null,
  date_label text not null,
  treasury   numeric(12, 2) not null check (treasury >= 0),
  bonds      jsonb not null default '[]',
  mind       text not null default 'mock' check (mind in ('mock', 'llm', 'mixed')),
  updated_at timestamptz not null default now()
);

create index events_agent_idx on public.events (agent_id, tick desc);
create index events_location_idx on public.events (location_id, tick desc);

-- Access -------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'world_state', 'locations', 'agents', 'market_prices',
    'events', 'conversations', 'gazette_editions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format(
      'create policy "Public read" on public.%I for select to anon, authenticated using (true)', t
    );
    execute format(
      'create policy "Service role writes" on public.%I for all to service_role using (true) with check (true)', t
    );
  end loop;
end
$$;

-- Saving a tick --------------------------------------------------------------

-- Applies everything a tick changed in one transaction, or nothing at all.
-- Raises an exception when the town is no longer at the expected tick.
create function public.commit_tick(expected_tick integer, payload jsonb)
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
         treasury = w.treasury, bonds = w.bonds, mind = w.mind, updated_at = now()
   where id = 1 and tick = expected_tick;
  if not found then
    raise exception 'The town is no longer at tick %', expected_tick using errcode = '40001';
  end if;

  update public.agents a
     set profession = n.profession, location_id = n.location_id, status = n.status,
         pounds = n.pounds, debt = n.debt, credit_limit = n.credit_limit, energy = n.energy,
         inventory = n.inventory, relationships = n.relationships, thoughts = n.thoughts,
         recent_actions = n.recent_actions, discharge_tick = n.discharge_tick,
         bankruptcies = n.bankruptcies, updated_at = now()
    from jsonb_populate_recordset(null::public.agents, payload -> 'agents') n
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
$$;

revoke all on function public.commit_tick(integer, jsonb) from public, anon, authenticated;
grant execute on function public.commit_tick(integer, jsonb) to service_role;

-- Realtime -------------------------------------------------------------------

-- The site subscribes to this one row and reloads the town when it changes.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.world_state;
  end if;
end
$$;
