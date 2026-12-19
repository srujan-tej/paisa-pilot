-- ensure_profile only creates the caller's own rows, which RLS already permits,
-- so it does not need SECURITY DEFINER (clears Supabase advisor lint 0029).
create or replace function public.ensure_profile()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  insert into public.profiles (id) values (uid) on conflict (id) do nothing;
  insert into public.notification_preferences (user_id) values (uid) on conflict (user_id) do nothing;
end;
$$;
