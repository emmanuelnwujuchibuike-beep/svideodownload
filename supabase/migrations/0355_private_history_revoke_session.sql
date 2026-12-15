-- 0355 · PRIVATE HISTORY: the sign-out lock's database half.
--
-- 0354 was applied live from an earlier copy that did not yet have this function (probed 2026-12-15: PGRST202), and an
-- applied migration never runs again - so it lives here. Same text as in 0354 (create or replace: safe either way).
--
-- Lock from a browser whose sign-in is already gone (the sign-out beacon can land after the auth cookie is cleared):
-- the session id comes only from that browser's httpOnly cookie, and this can only END a session, never open one.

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
end;
$$;

notify pgrst, 'reload schema';
