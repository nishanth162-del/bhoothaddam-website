-- Phase 1: accounts. Users, one-time email login codes, and login sessions.
-- Run once in the Supabase SQL editor AFTER 001. Safe to re-run. Does not touch waitlist_signups.

create table if not exists public.users (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  last_login_at  timestamptz,
  email          text not null unique,          -- always stored lower-case
  name           text,
  whatsapp       text,                           -- same normalisation as waitlist_signups (spaces/dashes stripped)
  google_sub     text unique                     -- Google account id, set when they sign in with Google
);
create index if not exists users_whatsapp_idx on public.users (whatsapp);

-- One-time 6-digit codes for email sign-in. Only a salted hash of the code is stored.
create table if not exists public.login_codes (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  email       text not null,
  code_hash   text not null,
  salt        text not null,
  expires_at  timestamptz not null,
  attempts    int  not null default 0,
  used_at     timestamptz
);
create index if not exists login_codes_email_idx on public.login_codes (email, created_at desc);

-- Login sessions. The browser holds a random token in an HttpOnly cookie; only its SHA-256 hash is stored here.
create table if not exists public.sessions (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  user_id     uuid not null references public.users(id) on delete cascade,
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  user_agent  text
);
create index if not exists sessions_user_idx on public.sessions (user_id);

-- Same lock-down as waitlist_signups: RLS on, no policies, so Supabase's public API sees nothing.
alter table public.users       enable row level security;
alter table public.login_codes enable row level security;
alter table public.sessions    enable row level security;
