-- Waitlist signups: the SOURCE OF TRUTH. Signups live here only — no Sheet mirror.
-- Run once in the Supabase SQL editor. Safe to re-run.

create table if not exists public.waitlist_signups (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  name         text not null,
  whatsapp     text not null unique,          -- unique constraint = unique index: a number joins once
  product      text not null check (product in ('course', 'one-on-one', 'bundle')),
  source       text not null default 'website'
);

-- Supabase exposes the public schema through its auto-generated API. Lock the table down:
-- with RLS on and NO policies, the public anon key can read/write nothing.
-- The backend connects with the database connection string (a privileged role), which is unaffected.
alter table public.waitlist_signups enable row level security;
