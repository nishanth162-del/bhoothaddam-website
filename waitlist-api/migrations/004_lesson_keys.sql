-- Lesson video encryption keys. Each lesson's video is AES-128 encrypted by scripts/encode-lesson.mjs;
-- the 16-byte key lives ONLY here (never in R2, never in git). The API hands it to a player only after the
-- same access check as the lesson (free preview, or signed in + entitlement). New upload = new version.
-- Run once in the Supabase SQL editor AFTER 003. Safe to re-run.

create table if not exists public.lesson_keys (
  lesson_id   text not null,
  version     int  not null,
  key         bytea not null check (octet_length(key) = 16),
  created_at  timestamptz not null default now(),
  primary key (lesson_id, version)
);

alter table public.lesson_keys enable row level security;
