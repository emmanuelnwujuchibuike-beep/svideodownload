-- ═══════════════════════════════════════════════════════════════════════════
--  0326 — Create Post + Edit Media (2026-11-06)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner brief, 2026-11-06 (design/create-post.html). Extends what exists and rebuilds nothing:
--
--   posts              + audience, aspect ratio, album, location, feeling, block, the post settings, sound start,
--                      client_draft_id (publish is idempotent), and the statuses 'processing' / 'failed'.
--                      `publisher_id` is the brief's author_id, `title` is its caption (0007).
--   post_media         + non-destructive edits, alt text, duration, cover, processing state.
--   post_drafts        A draft is NOT a posts row (owner decision 2026-11-06): 8 reads of posts have no status filter
--   post_draft_media   (the owner's profile grid, creator stats, memories) and posts needs a source_url and a title.
--                      A draft lives here until it is published; publish writes the real post.
--   hashtags, post_hashtags, post_mentions, post_tagged_users, post_media_tags, locations, albums, media_jobs.
--   stories.source_post_id   a story made by "Also share to your story".
--
-- Reused, not recreated: post_polls / poll_options / poll_votes (0022), post_collaborators (0140, 'pending' is the
-- brief's 'invited'), sounds (0125), scheduled_at + status 'scheduled' (0140), friend_favorites = close friends (0021,
-- the same list close-friends stories use, 0313), friendships = Frenz (0020), creator_memberships = subscribers (0227),
-- blocks (0006), notifications (0013).
--
-- Search is prefix + contains on lower(): no pg_trgm anywhere in this project yet, and the tables are small. A trigram
-- index is a later step when they are not.
--
-- Safe to run twice. Plain statements first, then every dollar-quoted block. No semicolon inside a quoted string.

-- ── posts ────────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.posts add column if not exists audience text not null default 'public';
alter table public.posts drop constraint if exists posts_audience_chk;
alter table public.posts add constraint posts_audience_chk check (audience in ('public', 'frenz', 'close_friends', 'subscribers', 'only_me'));
alter table public.posts add column if not exists aspect_ratio text;
alter table public.posts drop constraint if exists posts_aspect_ratio_chk;
alter table public.posts add constraint posts_aspect_ratio_chk check (aspect_ratio is null or aspect_ratio in ('1:1', '4:5', '9:16', '16:9'));
alter table public.posts add column if not exists album_id uuid;
alter table public.posts add column if not exists location_id uuid;
alter table public.posts add column if not exists feeling text;
alter table public.posts drop constraint if exists posts_feeling_chk;
alter table public.posts add constraint posts_feeling_chk check (feeling is null or char_length(feeling) between 1 and 40);
alter table public.posts add column if not exists block jsonb;
alter table public.posts drop constraint if exists posts_block_chk;
alter table public.posts add constraint posts_block_chk check (block is null or (jsonb_typeof(block) = 'object' and block ->> 'type' in ('link', 'product', 'countdown', 'event')));
alter table public.posts add column if not exists allow_comments boolean not null default true;
alter table public.posts add column if not exists allow_saving boolean not null default true;
alter table public.posts add column if not exists allow_remix boolean not null default true;
alter table public.posts add column if not exists hide_like_count boolean not null default false;
alter table public.posts add column if not exists paid_partnership boolean not null default false;
alter table public.posts add column if not exists sound_start_ms integer;
alter table public.posts drop constraint if exists posts_sound_start_chk;
alter table public.posts add constraint posts_sound_start_chk check (sound_start_ms is null or sound_start_ms >= 0);
alter table public.posts add column if not exists client_draft_id text;
create unique index if not exists posts_client_draft_uidx on public.posts (publisher_id, client_draft_id) where client_draft_id is not null;
create index if not exists posts_publisher_created_idx on public.posts (publisher_id, created_at desc);
-- 0140's list, plus 'processing' (edits still rendering) and 'failed' (moderation or processing refused it). Every feed
-- read filters status = 'published', so both stay out of every feed (0140's own note).
alter table public.posts drop constraint if exists posts_status_chk;
alter table public.posts add constraint posts_status_chk
  check (status in ('published', 'under_review', 'removed', 'scheduled', 'archived', 'processing', 'failed'));
alter table public.posts add column if not exists failed_reason text;

-- ── post_media ───────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.post_media add column if not exists edits jsonb not null default '{}'::jsonb;
alter table public.post_media drop constraint if exists post_media_edits_chk;
alter table public.post_media add constraint post_media_edits_chk check (jsonb_typeof(edits) = 'object');
alter table public.post_media add column if not exists alt_text text;
alter table public.post_media drop constraint if exists post_media_alt_chk;
alter table public.post_media add constraint post_media_alt_chk check (alt_text is null or char_length(alt_text) <= 1000);
alter table public.post_media add column if not exists alt_text_auto boolean not null default false;
alter table public.post_media add column if not exists duration_ms integer;
alter table public.post_media add column if not exists mime text;
alter table public.post_media add column if not exists size_bytes bigint;
alter table public.post_media add column if not exists cover_url text;
alter table public.post_media add column if not exists processed_url text;
alter table public.post_media add column if not exists blurhash text;
alter table public.post_media add column if not exists processing_state text not null default 'ready';
alter table public.post_media drop constraint if exists post_media_processing_chk;
alter table public.post_media add constraint post_media_processing_chk check (processing_state in ('ready', 'processing', 'failed'));

-- ── drafts ───────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.post_drafts (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references auth.users (id) on delete cascade,
  client_draft_id text not null,
  fields          jsonb not null default '{}'::jsonb,
  status          text not null default 'open',
  post_id         uuid references public.posts (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint post_drafts_client_chk check (char_length(client_draft_id) between 8 and 64),
  constraint post_drafts_fields_chk check (jsonb_typeof(fields) = 'object' and pg_column_size(fields) < 65536),
  constraint post_drafts_status_chk check (status in ('open', 'publishing', 'published', 'discarded')),
  constraint post_drafts_client_uniq unique (owner_id, client_draft_id)
);
create index if not exists post_drafts_owner_open_idx on public.post_drafts (owner_id, updated_at desc) where status = 'open';
alter table public.post_drafts enable row level security;
revoke all on public.post_drafts from public, anon, authenticated;
comment on table public.post_drafts is '0326: a post being composed. Written by the server only. Publish turns it into a posts row.';

create table if not exists public.post_draft_media (
  id             uuid primary key default gen_random_uuid(),
  draft_id       uuid not null references public.post_drafts (id) on delete cascade,
  owner_id       uuid not null references auth.users (id) on delete cascade,
  position       integer not null,
  kind           text not null,
  mime           text,
  size_bytes     bigint,
  width          integer,
  height         integer,
  duration_ms    integer,
  storage_key    text,
  url            text,
  thumbnail_url  text,
  cover_url      text,
  upload_status  text not null default 'pending',
  edits          jsonb not null default '{}'::jsonb,
  alt_text       text,
  alt_text_auto  boolean not null default false,
  people_tags    jsonb not null default '[]'::jsonb,
  upload_id      text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint post_draft_media_position_chk check (position between 0 and 19),
  constraint post_draft_media_kind_chk check (kind in ('image', 'video', 'gif')),
  constraint post_draft_media_status_chk check (upload_status in ('pending', 'uploading', 'uploaded', 'failed')),
  constraint post_draft_media_size_chk check (size_bytes is null or size_bytes > 0),
  constraint post_draft_media_edits_chk check (jsonb_typeof(edits) = 'object'),
  constraint post_draft_media_alt_chk check (alt_text is null or char_length(alt_text) <= 1000),
  constraint post_draft_media_tags_chk check (jsonb_typeof(people_tags) = 'array' and jsonb_array_length(people_tags) <= 20),
  constraint post_draft_media_position_uniq unique (draft_id, position) deferrable initially deferred
);
create index if not exists post_draft_media_draft_idx on public.post_draft_media (draft_id, position);
create index if not exists post_draft_media_stale_idx on public.post_draft_media (created_at) where upload_status in ('pending', 'uploading');
alter table public.post_draft_media enable row level security;
revoke all on public.post_draft_media from public, anon, authenticated;
-- the owner may READ their own items, so the composer can follow their upload status live (Realtime)
grant select on public.post_draft_media to authenticated;
drop policy if exists "post_draft_media own read" on public.post_draft_media;
create policy "post_draft_media own read" on public.post_draft_media for select to authenticated using (owner_id = auth.uid());
comment on table public.post_draft_media is '0326: one photo, video or GIF of a draft, with its non-destructive edits. Server writes only.';

-- ── hashtags and people ──────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.hashtags (
  id           uuid primary key default gen_random_uuid(),
  tag          text not null,
  post_count   integer not null default 0,
  last_used_at timestamptz,
  created_at   timestamptz not null default now(),
  constraint hashtags_tag_chk check (char_length(tag) between 1 and 50 and tag = lower(tag) and tag !~ '[[:space:]#]'),
  constraint hashtags_count_chk check (post_count >= 0)
);
create unique index if not exists hashtags_tag_uidx on public.hashtags (tag);
create index if not exists hashtags_count_idx on public.hashtags (post_count desc);
alter table public.hashtags enable row level security;
grant select on public.hashtags to anon, authenticated;
drop policy if exists "hashtags public read" on public.hashtags;
create policy "hashtags public read" on public.hashtags for select using (true);

create table if not exists public.post_hashtags (
  post_id    uuid not null references public.posts (id) on delete cascade,
  hashtag_id uuid not null references public.hashtags (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, hashtag_id)
);
create index if not exists post_hashtags_tag_idx on public.post_hashtags (hashtag_id, created_at desc);
alter table public.post_hashtags enable row level security;
revoke all on public.post_hashtags from public, anon, authenticated;

create table if not exists public.post_mentions (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_mentions_user_idx on public.post_mentions (user_id, created_at desc);
alter table public.post_mentions enable row level security;
revoke all on public.post_mentions from public, anon, authenticated;

create table if not exists public.post_tagged_users (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_tagged_users_user_idx on public.post_tagged_users (user_id, created_at desc);
alter table public.post_tagged_users enable row level security;
revoke all on public.post_tagged_users from public, anon, authenticated;

create table if not exists public.post_media_tags (
  media_id   uuid not null references public.post_media (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  x          real not null,
  y          real not null,
  created_at timestamptz not null default now(),
  primary key (media_id, user_id),
  constraint post_media_tags_xy_chk check (x between 0 and 1 and y between 0 and 1)
);
alter table public.post_media_tags enable row level security;
revoke all on public.post_media_tags from public, anon, authenticated;

-- ── locations, albums ────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.locations (
  id          uuid primary key default gen_random_uuid(),
  provider    text not null default 'mapbox',
  provider_id text not null,
  name        text not null,
  address     text,
  lat         double precision,
  lng         double precision,
  created_at  timestamptz not null default now(),
  constraint locations_name_chk check (char_length(name) between 1 and 120),
  constraint locations_provider_uniq unique (provider, provider_id)
);
alter table public.locations enable row level security;
grant select on public.locations to anon, authenticated;
drop policy if exists "locations public read" on public.locations;
create policy "locations public read" on public.locations for select using (true);

create table if not exists public.albums (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references auth.users (id) on delete cascade,
  name           text not null,
  cover_media_id uuid,
  created_at     timestamptz not null default now(),
  constraint albums_name_chk check (char_length(btrim(name)) between 1 and 40)
);
create unique index if not exists albums_owner_name_uidx on public.albums (owner_id, lower(btrim(name)));
alter table public.albums enable row level security;
revoke all on public.albums from public, anon, authenticated;
grant select on public.albums to authenticated;
drop policy if exists "albums own read" on public.albums;
create policy "albums own read" on public.albums for select to authenticated using (owner_id = auth.uid());

-- ── processing queue ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.media_jobs (
  id            uuid primary key default gen_random_uuid(),
  post_media_id uuid not null references public.post_media (id) on delete cascade,
  post_id       uuid not null references public.posts (id) on delete cascade,
  kind          text not null,
  status        text not null default 'queued',
  attempts      integer not null default 0,
  error         text,
  run_after     timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint media_jobs_kind_chk check (kind in ('image_render', 'video_render')),
  constraint media_jobs_status_chk check (status in ('queued', 'running', 'done', 'failed')),
  constraint media_jobs_attempts_chk check (attempts between 0 and 10)
);
create unique index if not exists media_jobs_media_uidx on public.media_jobs (post_media_id, kind);
create index if not exists media_jobs_due_idx on public.media_jobs (run_after) where status = 'queued';
alter table public.media_jobs enable row level security;
revoke all on public.media_jobs from public, anon, authenticated;

-- ── stories ──────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.stories add column if not exists source_post_id uuid references public.posts (id) on delete set null;

-- ═══ dollar-quoted blocks, triggers and grants ════════════════════════════════════════════════════════════════════

create or replace function public.touch_updated_at_0326() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- hashtags.post_count follows post_hashtags: a row is written at publish and goes with the post
create or replace function public.hashtag_count_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.hashtags set post_count = post_count + 1, last_used_at = now() where id = new.hashtag_id;
    return new;
  end if;
  update public.hashtags set post_count = greatest(0, post_count - 1) where id = old.hashtag_id;
  return old;
end;
$$;

/*
  May this viewer see this post? ONE rule for every reader (owner brief 4.2). A null viewer is a signed-out visitor.
  The owner always may. Anyone else: only a published post, never across a block, never a suspended author's, and then
  by audience: public (with the legacy visibility rule), Frenz (an accepted friendship), close friends (the author's
  starred friends, as close-friends stories), subscribers (an active Exclusive subscription), only me (nobody).
*/
create or replace function public.can_view_post(p_post_id uuid, p_viewer uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_author     uuid;
  v_status     text;
  v_audience   text;
  v_visibility text;
begin
  select publisher_id, status, coalesce(audience, 'public'), visibility
    into v_author, v_status, v_audience, v_visibility
    from public.posts where id = p_post_id;
  if not found then return false; end if;
  if p_viewer is not null and p_viewer = v_author then return true; end if;
  if v_status <> 'published' then return false; end if;
  if exists (select 1 from public.profiles p where p.id = v_author and coalesce(p.is_suspended, false)) then return false; end if;
  if p_viewer is not null and exists (
    select 1 from public.blocks b
     where (b.blocker_id = v_author and b.blocked_id = p_viewer) or (b.blocker_id = p_viewer and b.blocked_id = v_author)
  ) then
    return false;
  end if;
  if v_audience = 'public' then
    if v_visibility = 'public' then return true; end if;
    if v_visibility = 'followers' and p_viewer is not null then
      return exists (select 1 from public.follows f where f.follower_id = p_viewer and f.following_id = v_author);
    end if;
    return false;
  end if;
  if p_viewer is null then return false; end if;
  if v_audience = 'frenz' then
    return exists (
      select 1 from public.friendships f
       where (f.user_low = v_author and f.user_high = p_viewer) or (f.user_low = p_viewer and f.user_high = v_author)
    );
  end if;
  if v_audience = 'close_friends' then
    return exists (select 1 from public.friend_favorites ff where ff.user_id = v_author and ff.friend_id = p_viewer);
  end if;
  if v_audience = 'subscribers' then
    return exists (
      select 1 from public.creator_memberships m
       where m.creator_id = v_author and m.member_id = p_viewer and m.status = 'active' and m.billing = 'sub'
         and m.period_end > now()
    );
  end if;
  return false;
end;
$$;

-- @ autocomplete: people the caller follows first, then a handle that starts with what they typed, then a name match.
-- Never someone who blocked the caller (or whom they blocked), a suspended account, or one without a handle.
create or replace function public.search_users_for_mention(q text, p_limit integer default 8)
returns table (id uuid, handle text, display_name text, avatar_url text, is_verified boolean, followed boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_me   uuid := auth.uid();
  v_q    text := lower(btrim(coalesce(q, '')));
  v_like text;
  v_n    integer := least(greatest(coalesce(p_limit, 8), 1), 20);
begin
  if v_me is null then return; end if;
  v_q := ltrim(v_q, '@');
  v_q := left(regexp_replace(v_q, '[^a-z0-9_. ]', '', 'g'), 30);
  v_like := replace(v_q, '_', '\_');
  return query
    select p.id, p.handle, p.display_name, p.avatar_url, coalesce(p.is_verified, false),
           exists (select 1 from public.follows f where f.follower_id = v_me and f.following_id = p.id) as followed
      from public.profiles p
     where p.handle is not null and p.id <> v_me and not coalesce(p.is_suspended, false)
       and (v_q = '' or lower(p.handle) like v_like || '%' or lower(coalesce(p.display_name, '')) like '%' || v_like || '%')
       and not exists (
         select 1 from public.blocks b
          where (b.blocker_id = p.id and b.blocked_id = v_me) or (b.blocker_id = v_me and b.blocked_id = p.id)
       )
     order by followed desc, (lower(p.handle) like v_like || '%') desc, char_length(p.handle), p.handle
     limit v_n;
end;
$$;

-- # autocomplete. Nothing typed: the tags used most in the last 48 hours.
create or replace function public.search_hashtags(q text, p_limit integer default 8)
returns table (tag text, post_count integer)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := left(regexp_replace(lower(btrim(coalesce(q, ''))), '[[:space:]#]', '', 'g'), 50);
  v_n integer := least(greatest(coalesce(p_limit, 8), 1), 20);
begin
  if v_q = '' then
    return query
      select h.tag, h.post_count
        from public.hashtags h
        join public.post_hashtags ph on ph.hashtag_id = h.id and ph.created_at > now() - interval '48 hours'
       group by h.id, h.tag, h.post_count
       order by count(*) desc, h.post_count desc
       limit v_n;
    return;
  end if;
  return query
    select h.tag, h.post_count from public.hashtags h
     where h.tag like replace(v_q, '_', '\_') || '%'
     order by h.post_count desc, char_length(h.tag), h.tag
     limit v_n;
end;
$$;

create or replace function public.get_close_friends_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.friend_favorites where user_id = auth.uid();
$$;

/*
  The best hours to post, from when the caller's followers viewed posts over the last 30 days, in the caller's own time
  zone. Too little to go on (fewer than 30 views): the two usual peaks, 12:30 and 20:00.
*/
create or replace function public.get_best_post_times(tz text)
returns table (hour integer, minute integer, score integer)
language plpgsql stable security definer set search_path = public as $$
declare
  v_me    uuid := auth.uid();
  v_tz    text := coalesce(nullif(btrim(tz), ''), 'UTC');
  v_total integer;
begin
  if v_me is null then return; end if;
  if not exists (select 1 from pg_timezone_names where name = v_tz) then v_tz := 'UTC'; end if;
  select count(*) into v_total
    from public.post_views v join public.follows f on f.follower_id = v.viewer_id and f.following_id = v_me
   where v.created_at > now() - interval '30 days';
  if coalesce(v_total, 0) < 30 then
    return query select * from (values (12, 30, 0), (20, 0, 0)) as t(hour, minute, score);
    return;
  end if;
  return query
    select extract(hour from (v.created_at at time zone v_tz))::integer as hour, 0 as minute, count(*)::integer as score
      from public.post_views v join public.follows f on f.follower_id = v.viewer_id and f.following_id = v_me
     where v.created_at > now() - interval '30 days'
     group by 1 order by 3 desc limit 3;
end;
$$;

-- The draft's new order, in one transaction: the position unique constraint is deferred, so a swap never collides.
create or replace function public.reorder_draft_media(p_user uuid, p_draft_id uuid, p_order uuid[]) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_n   integer;
  v_has integer;
  i     integer;
begin
  if not exists (select 1 from public.post_drafts d where d.id = p_draft_id and d.owner_id = p_user and d.status = 'open') then
    return false;
  end if;
  v_n := coalesce(array_length(p_order, 1), 0);
  select count(*) into v_has from public.post_draft_media where draft_id = p_draft_id;
  if v_n <> v_has or v_n <> (select count(distinct x) from unnest(p_order) x) then return false; end if;
  if exists (select 1 from unnest(p_order) x where not exists (select 1 from public.post_draft_media m where m.id = x and m.draft_id = p_draft_id)) then
    return false;
  end if;
  set constraints all deferred;
  for i in 1 .. v_n loop
    update public.post_draft_media set position = i - 1, updated_at = now() where id = p_order[i];
  end loop;
  update public.post_drafts set updated_at = now() where id = p_draft_id;
  return true;
end;
$$;

do $$
begin
  execute 'drop trigger if exists post_drafts_touch on public.post_drafts';
  execute 'create trigger post_drafts_touch before update on public.post_drafts for each row execute function public.touch_updated_at_0326()';
  execute 'drop trigger if exists post_draft_media_touch on public.post_draft_media';
  execute 'create trigger post_draft_media_touch before update on public.post_draft_media for each row execute function public.touch_updated_at_0326()';
  execute 'drop trigger if exists media_jobs_touch on public.media_jobs';
  execute 'create trigger media_jobs_touch before update on public.media_jobs for each row execute function public.touch_updated_at_0326()';
  execute 'drop trigger if exists post_hashtags_count on public.post_hashtags';
  execute 'create trigger post_hashtags_count after insert or delete on public.post_hashtags for each row execute function public.hashtag_count_sync()';

  execute 'revoke all on function public.can_view_post(uuid, uuid) from public, anon, authenticated';
  execute 'grant execute on function public.can_view_post(uuid, uuid) to service_role';
  execute 'revoke all on function public.search_users_for_mention(text, integer) from public, anon';
  execute 'grant execute on function public.search_users_for_mention(text, integer) to authenticated, service_role';
  execute 'revoke all on function public.search_hashtags(text, integer) from public, anon';
  execute 'grant execute on function public.search_hashtags(text, integer) to authenticated, service_role';
  execute 'revoke all on function public.get_close_friends_count() from public, anon';
  execute 'grant execute on function public.get_close_friends_count() to authenticated, service_role';
  execute 'revoke all on function public.get_best_post_times(text) from public, anon';
  execute 'grant execute on function public.get_best_post_times(text) to authenticated, service_role';
  execute 'revoke all on function public.reorder_draft_media(uuid, uuid, uuid[]) from public, anon, authenticated';
  execute 'grant execute on function public.reorder_draft_media(uuid, uuid, uuid[]) to service_role';
  execute 'revoke all on function public.hashtag_count_sync() from public, anon, authenticated';
end;
$$;
