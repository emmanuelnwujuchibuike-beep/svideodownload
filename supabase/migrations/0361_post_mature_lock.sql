-- Mature posts (owner, 2026-12-19): "when mature post is off, content showing nakedness should not display, it should
-- show a total covered with eye icon". posts.is_nsfw (0007) is the mark; until now nothing ever set it.
--   · the creator ticks "Mature content" when posting (compose, the Reel/Story composer) or later on their own post;
--   · an admin can mark or unmark any post from the moderation queue, and that decision is LOCKED: the creator can no
--     longer change it (so a post an admin marked can't simply be unmarked by its owner).
-- "Mature" is non-sexual nudity (art, swimwear, partial nudity, breastfeeding, medical), suggestive content, violence
-- and strong language. Sexual or explicit content stays banned and is removed, never covered.
alter table public.posts add column if not exists nsfw_locked boolean not null default false;

comment on column public.posts.is_nsfw is 'Mature: covered for anyone who has not turned on mature posts (lib/social/mature.ts). Set by the creator or an admin.';
comment on column public.posts.nsfw_locked is 'An admin set is_nsfw: the creator can no longer change it.';

-- The lock must hold against the creator's own session too: "posts owner all" (0007) lets an owner update any column
-- of their post through the REST API. A BEFORE UPDATE trigger (the 0257 pattern) puts nsfw_locked back, and is_nsfw
-- too while it is locked, when the change comes from an end-user session (auth.uid() set). Server-side callers
-- (the admin client in lib/social/moderation.ts) have no auth.uid() and are unchanged.
-- Re-runnable. Every dollar-quoted block is at the end.

create or replace function public.posts_protect_mature_lock()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if auth.uid() is null then
    return new;
  end if;
  new.nsfw_locked := old.nsfw_locked;
  if old.nsfw_locked then
    new.is_nsfw := old.is_nsfw;
  end if;
  return new;
end;
$fn$;

do $$
begin
  execute 'drop trigger if exists posts_protect_mature_lock on public.posts';
  execute 'create trigger posts_protect_mature_lock before update on public.posts for each row execute function public.posts_protect_mature_lock()';
  execute 'revoke all on function public.posts_protect_mature_lock() from public, anon, authenticated';
end;
$$;
