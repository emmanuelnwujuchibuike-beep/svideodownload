-- Private History: 0355 + 0356 by hand (2026-12-15).
-- Probed after f3f19be deployed: downloads.private_bytes missing (42703) and revoke_private_history_session missing
-- (PGRST202) - the Supabase GitHub migration runner did not apply them (as on 2026-09-20). Until this runs, Move to
-- Private answers "isn't available right now".
--
-- Supabase dashboard -> SQL editor -> paste ALL of this -> Run. Safe to run more than once.
-- The last query lists the live access rules on downloads: every row should end in "and (NOT is_private)".

-- ─────────────────────────────── 0355 ───────────────────────────────
create or replace function public.revoke_private_history_session(p_session uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_session is null then return jsonb_build_object('ok', false); end if;
  update public.history_private_sessions set revoked_at = now() where id = p_session and revoked_at is null;
  return jsonb_build_object('ok', true);
end;
$$;

do $$
begin
  execute 'revoke all on function public.revoke_private_history_session(uuid) from public, anon, authenticated';
  execute 'grant execute on function public.revoke_private_history_session(uuid) to service_role';
end $$;

-- ─────────────────────────────── 0356 ───────────────────────────────
alter table public.downloads add column if not exists private_bytes bigint;
comment on column public.downloads.private_bytes is 'Private History (0356): bytes this private item keeps in the private vault, counted against the plan Private storage cap. Null when not private.';

-- ─────────────────────────────── the ledger + the cache ───────────────────────────────
do $$
begin
  insert into supabase_migrations.schema_migrations (version, name)
  values ('0355', 'private_history_revoke_session'), ('0356', 'private_history_storage')
  on conflict (version) do nothing;
exception when others then
  raise notice 'migration ledger not updated (%): the runner may re-apply 0355-0356, which is harmless', sqlerrm;
end $$;

notify pgrst, 'reload schema';

-- ─────────────────────────────── check ───────────────────────────────
select policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'downloads' order by policyname;
