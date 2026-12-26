-- Bramstead 003: the visit counter behind /stats.
--
-- Safe to run any number of times. It only adds tables, and touches nothing the
-- simulation uses. `npm run db:setup` applies it, and the site applies these
-- same statements by itself if a visit arrives before the tables exist
-- (src/lib/db/visits.ts). A test keeps the two in step.
--
-- No address or browser name is ever stored. visit_hashes holds keyed hashes
-- that change every day, and each is deleted once its day is well over.

begin;

create table if not exists public.visit_pages (
  day date not null,
  path text not null,
  views integer not null default 0,
  primary key (day, path)
);

create table if not exists public.visit_days (
  day date primary key,
  visitors integer not null default 0
);

create table if not exists public.visit_hashes (
  day date not null,
  hash text not null,
  views integer not null default 1,
  primary key (day, hash)
);

alter table public.visit_pages enable row level security;

alter table public.visit_days enable row level security;

alter table public.visit_hashes enable row level security;

commit;
