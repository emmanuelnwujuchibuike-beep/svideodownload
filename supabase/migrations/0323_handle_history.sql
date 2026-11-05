-- 0323 - Old usernames keep working (owner, 2026-11-05).
--
-- "When I change username and want to go back to the profile page immediately it always shows page not found" - and
-- every link anyone ever shared with the old @handle broke the moment it changed. This keeps one row per handle a
-- member has given up, pointing at the account, so /old-handle redirects to the account's CURRENT profile.
--
--   handle_history   the old handle (lowercase, unique), the account it belonged to, when it was given up.
--
-- Written only by the server (app/api/profile PATCH, service role) when a handle changes. Read only by the server
-- (lib/social/profile.ts) and only after NO live profile has the handle - a handle someone else now owns always shows
-- that person, never a redirect. Service role only: no client may read which handles an account used to have.

create table if not exists public.handle_history (
  old_handle text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  changed_at timestamptz not null default now()
);

create index if not exists handle_history_user_idx on public.handle_history (user_id);

alter table public.handle_history enable row level security;

revoke all on table public.handle_history from anon, authenticated;
