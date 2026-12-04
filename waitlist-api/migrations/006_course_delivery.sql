-- Course delivery: which lesson has which video (and whether it's live), student progress, lesson resources.
-- The lesson STRUCTURE (modules, titles, free preview) stays in src/data/courses.json; this is the delivery state,
-- so publishing a recorded lesson needs no code change or deploy.
-- Run once in the Supabase SQL editor AFTER 005. Safe to re-run.

-- One row per lesson that has a video. Written by scripts/encode-lesson.mjs (as 'draft'); published from /admin.
create table if not exists public.lesson_media (
  lesson_id     text primary key,
  hls_prefix    text not null,                 -- R2 folder, e.g. lessons/m1-l1/v2 (private bucket)
  version       int  not null,                 -- matches lesson_keys.version
  duration_sec  int,
  status        text not null default 'draft' check (status in ('draft', 'live')),
  release_at    timestamptz,                   -- optional drip date: live but locked for students until then
  updated_at    timestamptz not null default now()
);

-- Where each student is in each lesson. One row per user + lesson.
create table if not exists public.lesson_progress (
  user_id       uuid not null references public.users(id) on delete cascade,
  lesson_id     text not null,
  position_sec  int  not null default 0,
  completed_at  timestamptz,
  updated_at    timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

-- Downloadable files per lesson (Blender projects, PDFs). Stored in the private R2 bucket; served as short-lived links.
create table if not exists public.lesson_resources (
  id          uuid primary key default gen_random_uuid(),
  lesson_id   text not null,
  title       text not null,
  r2_key      text not null unique,             -- e.g. resources/m1-l1/scene.blend
  size_bytes  bigint,
  created_at  timestamptz not null default now()
);
create index if not exists lesson_resources_lesson_idx on public.lesson_resources (lesson_id);

alter table public.lesson_media     enable row level security;
alter table public.lesson_progress  enable row level security;
alter table public.lesson_resources enable row level security;
revoke all on public.lesson_media, public.lesson_progress, public.lesson_resources from anon, authenticated;
