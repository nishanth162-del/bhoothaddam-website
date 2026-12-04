-- Phase 2: entitlements = "this user may watch this course". The single source of truth for `enrolled`.
-- Today they are granted by hand from the admin page (testers, gifts, early students).
-- Payments (later) insert rows with source='payment' and a UNIQUE order_id, inside the same transaction as the order.
-- Run once in the Supabase SQL editor AFTER 002. Safe to re-run.

create table if not exists public.entitlements (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  user_id     uuid not null references public.users(id) on delete cascade,
  course_id   text not null,                    -- 'c1' (the course) or 'one-on-one'
  source      text not null check (source in ('manual', 'payment')),
  order_id    text unique,                      -- set by payments; unique = one payment can grant at most once
  granted_by  text,                             -- admin email for manual grants
  note        text,
  revoked_at  timestamptz                       -- refunds / mistakes: revoke, never delete (keeps history)
);
-- At most one ACTIVE grant per user per course.
create unique index if not exists entitlements_active_uidx on public.entitlements (user_id, course_id) where revoked_at is null;

alter table public.entitlements enable row level security;
