-- Part 10: privilege hardening found when the schema was first applied to a hosted Supabase project.
--
-- 1. Hosted Supabase grants every new table, view and function in public to anon and authenticated by
--    default. 0007 revoked table grants, but user_feed (0009) was created afterwards and received all
--    privileges for anon. DATABASE.md section 5: anon has no access to any table.
-- 2. Make default deny the default: future objects get no client grants unless a migration adds them.
-- 3. Pin search_path on every function in public (Supabase security advisor, lint 0011).

revoke all on public.user_feed from anon, authenticated;
grant select on public.user_feed to authenticated;

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated, public;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proconfig is null
  loop
    execute format('alter function %s set search_path = public', r.sig);
  end loop;
end;
$$;
