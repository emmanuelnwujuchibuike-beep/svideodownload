-- ═══════════════════════════════════════════════════════════════════════════
--  0314 — A reel made with a sound can keep its own audio (2026-11-01)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-11-01: "Using sound should show an editor side where users can
-- mute existing sound." Until now the worker always REPLACED a reel's audio
-- with the picked sound (0308). The composer's sound editor now lets the
-- creator keep the video's own sound under it instead, and the worker mixes
-- the two (server/services/sound-mix-service.ts).
--
--   posts.sound_keep_original   false (the old behaviour, the default) = the
--                               sound replaces the video's audio, true = the
--                               two are mixed
--
-- Written by the server only (app/api/stories, service role), read by the
-- worker. No policy change: posts rows are already written server-side.

alter table public.posts add column if not exists sound_keep_original boolean not null default false;
