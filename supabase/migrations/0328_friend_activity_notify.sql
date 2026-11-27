-- ═══════════════════════════════════════════════════════════════════════════
--  0328 — friend activity: push ON by default, email OFF by default (owner, 2026-11-27)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "I told you before that email push should be default off, not the push." Friend activity is the alert that
-- someone you recently chatted or interacted with (or asked to hear from) posted or added a story
-- (lib/social/creator-notify-emit.ts). Until now its push and its email had no switch of their own: the email went to
-- everyone the global optional-email switch allowed, which is on by default.
--
-- ── The member's two switches (notification_settings) ───────────────────────
--   friend_activity_push   push me when a friend posts or adds a story    (default TRUE)
--   friend_activity_email  email me when a friend posts or adds a story   (default FALSE, the member opts in)
--   Independent: changing one never touches the other. The global controls still apply on top: master / push switches,
--   the news category, quiet hours, delivery rules for push, and the global optional-email switch (0253) for email.
--   The member writes them through /api/notification-settings (their own row, the server's service role). The 0046
--   policy "notification settings self all" already scopes the row to its owner.
--
-- Until this runs the code treats the columns as missing: push stays on and NO friend-activity email is sent.
-- Depends on 0046 (notification_settings). Safe to run twice. No semicolon inside any quoted string or comment.

alter table public.notification_settings add column if not exists friend_activity_push boolean not null default true;
alter table public.notification_settings add column if not exists friend_activity_email boolean not null default false;
comment on column public.notification_settings.friend_activity_push is '0328: push me when someone I talk to posts or adds a story. Default on. The global push controls still apply.';
comment on column public.notification_settings.friend_activity_email is '0328: email me when someone I talk to posts or adds a story. Default OFF, the member opts in. The global optional-email switch still applies.';
