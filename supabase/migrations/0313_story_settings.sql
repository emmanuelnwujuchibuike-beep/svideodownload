-- ═══════════════════════════════════════════════════════════════════════════
--  0313 — Story settings: audience, hide-from, replies rule (2026-10-31)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-10-31: "some story features is showing not built, build it
-- perfectly". Settings → Stories listed two rows as NOT BUILT YET:
--
--   Story privacy   "Story audience is chosen per story in the composer; there
--                   is no saved default to edit here yet."
--   Story replies   "Replies follow your message-request setting; there is no
--                   separate story control yet."
--
-- This adds the storage those need, and nothing else:
--
--   stories.audience           'everyone' (the old behaviour, the default) or
--                              'close_friends' — the friends the author has
--                              starred as favourites (friend_favorites, 0021),
--                              the same "close friends" the repost audience and
--                              smart delivery already use.
--   story_settings             one row per member: the composer's default
--                              audience, who may reply (everyone / people the
--                              author follows / nobody) and whether new stories
--                              may be reshared (stories.allow_reshare, 0081).
--   story_hidden_from          people a member never shows their stories to,
--                              whatever else is true ("Hide story from").
--
-- story_view_access (0285, widened in 0287) learns both new rules, so views,
-- replies and reshares refuse exactly what the rings refuse
-- (lib/social/stories.ts reads the same two tables).
--
-- Member sessions READ their own settings rows only; every write goes through
-- the server (PATCH /api/stories/settings, /api/stories/hidden) on the service
-- role, as every story write has since 0285.
--
-- ── Runner rules (lib/platform/migration-strings.test.ts) ──────────────────
-- Plain $$ only, the function body last, grants in a do-block, no semicolon
-- inside a quoted string.

-- ── 1 · who one story reaches ──────────────────────────────────────────────
alter table public.stories
  add column if not exists audience text not null default 'everyone';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stories_audience_chk') then
    alter table public.stories add constraint stories_audience_chk check (audience in ('everyone', 'close_friends'));
  end if;
end
$$;

-- ── 2 · a member's story settings ──────────────────────────────────────────
create table if not exists public.story_settings (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  default_audience  text not null default 'everyone' check (default_audience in ('everyone', 'close_friends')),
  replies           text not null default 'everyone' check (replies in ('everyone', 'following', 'off')),
  allow_reshare     boolean not null default true,
  updated_at        timestamptz not null default now()
);

alter table public.story_settings enable row level security;

drop policy if exists "story_settings own read" on public.story_settings;
create policy "story_settings own read" on public.story_settings
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.story_settings from anon;
revoke insert, update, delete, truncate, references, trigger on table public.story_settings from authenticated;
grant select on table public.story_settings to authenticated;

-- ── 3 · hide my stories from these people ──────────────────────────────────
create table if not exists public.story_hidden_from (
  owner_id    uuid not null references auth.users (id) on delete cascade,
  hidden_id   uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (owner_id, hidden_id),
  constraint story_hidden_from_not_self check (owner_id <> hidden_id)
);

-- the rings ask "which of these authors hide from ME" — by the hidden person
create index if not exists story_hidden_from_hidden_idx on public.story_hidden_from (hidden_id);

alter table public.story_hidden_from enable row level security;

drop policy if exists "story_hidden_from own read" on public.story_hidden_from;
create policy "story_hidden_from own read" on public.story_hidden_from
  for select to authenticated
  using (owner_id = (select auth.uid()));

revoke all on table public.story_hidden_from from anon;
revoke insert, update, delete, truncate, references, trigger on table public.story_hidden_from from authenticated;
grant select on table public.story_hidden_from to authenticated;

-- ── 4 · story_view_access: 0287's body plus the two new rules ──────────────
create or replace function public.story_view_access(p_story uuid, p_viewer uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_author uuid;
  v_expires timestamptz;
  v_audience text;
  v_handle text;
  v_visibility text;
  v_suspended boolean;
  v_hidden boolean;
  v_friends boolean;
begin
  if p_story is null or p_viewer is null then
    return 'forbidden';
  end if;
  select s.user_id, s.expires_at, s.audience into v_author, v_expires, v_audience from public.stories s where s.id = p_story;
  if not found then
    return 'missing';
  end if;
  if v_expires <= now() then
    return 'expired';
  end if;
  if v_author = p_viewer then
    return 'self';
  end if;
  if exists (
    select 1 from public.blocks b
    where (b.blocker_id = v_author and b.blocked_id = p_viewer)
       or (b.blocker_id = p_viewer and b.blocked_id = v_author)
  ) then
    return 'forbidden';
  end if;
  if exists (
    select 1 from public.user_restrictions r
    where r.scope = 'status'
      and ((r.restrictor_id = v_author and r.restricted_id = p_viewer)
        or (r.restrictor_id = p_viewer and r.restricted_id = v_author))
  ) then
    return 'forbidden';
  end if;
  -- 0313: "Hide story from" beats every tie
  if exists (
    select 1 from public.story_hidden_from h where h.owner_id = v_author and h.hidden_id = p_viewer
  ) then
    return 'forbidden';
  end if;
  -- 0313: a close-friends story reaches only the friends the author starred
  if v_audience = 'close_friends' and not exists (
    select 1 from public.friend_favorites ff where ff.user_id = v_author and ff.friend_id = p_viewer
  ) then
    return 'forbidden';
  end if;
  select p.handle, p.visibility, coalesce(p.is_suspended, false), coalesce(p.is_hidden, false)
    into v_handle, v_visibility, v_suspended, v_hidden
    from public.profiles p where p.id = v_author;
  if not found or v_handle is null or v_suspended then
    return 'forbidden';
  end if;
  v_friends := exists (
    select 1 from public.friendships f
    where (f.user_low = v_author and f.user_high = p_viewer)
       or (f.user_low = p_viewer and f.user_high = v_author)
  );
  if v_hidden and not v_friends then
    return 'forbidden';
  end if;
  if v_visibility = 'public' then
    return 'ok';
  end if;
  if v_visibility = 'followers' and exists (
    select 1 from public.follows fo where fo.follower_id = p_viewer and fo.following_id = v_author
  ) then
    return 'ok';
  end if;
  -- 0313: a close friend is a friend the author chose by hand, so their close-friends story reaches them
  if v_audience = 'close_friends' and v_friends then
    return 'ok';
  end if;
  if exists (
    select 1 from public.conversations c
    where c.type = 'direct'
      and ((c.user_low = v_author and c.user_high = p_viewer)
        or (c.user_low = p_viewer and c.user_high = v_author))
  ) then
    return 'ok';
  end if;
  return 'forbidden';
end
$$;

do $$
begin
  revoke all on function public.story_view_access(uuid, uuid) from public, anon, authenticated;
  grant execute on function public.story_view_access(uuid, uuid) to service_role;
end
$$;
