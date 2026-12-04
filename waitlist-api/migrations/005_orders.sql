-- Payments (Razorpay) + audit log. Run once in the Supabase SQL editor AFTER 004. Safe to re-run.
-- (004 is lesson_keys, so orders are 005.)

-- Orders: one row per checkout attempt. The amount always comes from the server's price table, never the browser.
create table if not exists public.orders (
  id                   uuid primary key default gen_random_uuid(),
  created_at           timestamptz not null default now(),
  user_id              uuid not null references public.users(id) on delete restrict,
  product_id           text not null check (product_id in ('course', 'one-on-one', 'bundle')),
  amount_paise         int  not null check (amount_paise > 0),
  currency             text not null default 'INR',
  status               text not null default 'creating' check (status in ('creating', 'created', 'paid', 'failed', 'expired')),
  attempt              int  not null,
  idempotency_key      text not null unique,          -- user_id:product_id:attempt
  razorpay_order_id    text unique,
  razorpay_payment_id  text unique,                   -- one payment can pay at most one order
  paid_at              timestamptz,
  failure_reason       text
);
create index if not exists orders_user_product_idx on public.orders (user_id, product_id, created_at desc);

-- A bundle grants two entitlements (course + 1-on-1) from ONE order, so order_id is unique per course, not globally.
alter table public.entitlements drop constraint if exists entitlements_order_id_key;
create unique index if not exists entitlements_order_course_uidx on public.entitlements (order_id, course_id) where order_id is not null;

-- Audit log: every grant / revoke / payment event. Append-only: rows are never updated or deleted by the app.
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       text not null,        -- 'admin:<user id>' | 'razorpay-webhook' | 'restore-access' | 'system'
  action      text not null,        -- 'grant' | 'revoke' | 'order_created' | 'payment_captured' | 'payment_failed' | 'restore_granted' ...
  user_id     uuid,
  order_id    uuid,
  details     jsonb not null default '{}'::jsonb
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);

alter table public.orders    enable row level security;
alter table public.audit_log enable row level security;

-- Defence in depth: RLS (no policies) already blocks Supabase's public API; also remove its table privileges.
-- The backend connects as the database owner and is unaffected.
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
