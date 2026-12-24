-- Part 27: real email finder, Hunter (task T36).
--
-- contacts.source already holds the provider id ('mock', 'hunter'). New columns:
--   role_kind   who the contact is, in Doorstep's preferred order: founder, leader, hiring, generic
--   verified_at when the provider last verified the address (null when it was not verified)
--   found_from  the public page (or 'hunter.io') the address came from, shown in the draft editor
-- Users already read contacts of their matched companies (0007); the new columns follow that policy.
-- save_company_lookup is replaced so it stores the new fields. Safe to run twice.

alter table public.contacts add column if not exists role_kind text;
alter table public.contacts add column if not exists verified_at timestamptz;
alter table public.contacts add column if not exists found_from text;

alter table public.contacts drop constraint if exists contacts_role_kind_check;
alter table public.contacts add constraint contacts_role_kind_check
  check (role_kind is null or role_kind in ('founder', 'leader', 'hiring', 'generic'));
alter table public.contacts drop constraint if exists contacts_found_from_check;
alter table public.contacts add constraint contacts_found_from_check
  check (found_from is null or (length(found_from) <= 500
         and (found_from = 'hunter.io' or found_from ~ '^https?://[^[:space:]]+$')));

create or replace function public.save_company_lookup(p_company_id uuid, p_contacts jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare
  v_stored int;
  v_valid int;
  v_status public.contact_lookup_status;
begin
  if jsonb_typeof(coalesce(p_contacts, '[]'::jsonb)) <> 'array' then
    raise exception 'p_contacts must be an array' using errcode = '22023';
  end if;

  with input as (
    select distinct on (lower(trim(c->>'email')))
           lower(trim(c->>'email')) as email,
           (c->>'email_status')::public.email_status as email_status,
           left(nullif(trim(c->>'full_name'), ''), 200) as full_name,
           left(nullif(trim(c->>'title'), ''), 200) as title,
           left(coalesce(nullif(trim(c->>'source'), ''), 'unknown'), 64) as source,
           case when c->>'role_kind' in ('founder', 'leader', 'hiring', 'generic')
                then c->>'role_kind' end as role_kind,
           case when nullif(c->>'verified_at', '') is not null
                then (c->>'verified_at')::timestamptz end as verified_at,
           case when c->>'found_from' = 'hunter.io'
                  or (length(c->>'found_from') <= 500 and c->>'found_from' ~ '^https?://[^[:space:]]+$')
                then c->>'found_from' end as found_from
      from jsonb_array_elements(coalesce(p_contacts, '[]'::jsonb)) c
     where position('@' in coalesce(c->>'email', '')) > 1
       and lower(trim(c->>'email')) not in (select s.email from public.suppression_list s)
  ), upserted as (
    insert into public.contacts (company_id, email, email_status, full_name, title, source, role_kind,
                                 verified_at, found_from, found_at)
    select p_company_id, i.email, i.email_status, i.full_name, i.title, i.source, i.role_kind,
           i.verified_at, i.found_from, now()
      from input i
    on conflict (company_id, email) do update
      set email_status = excluded.email_status,
          full_name = coalesce(excluded.full_name, contacts.full_name),
          title = coalesce(excluded.title, contacts.title),
          source = excluded.source,
          role_kind = coalesce(excluded.role_kind, contacts.role_kind),
          verified_at = coalesce(excluded.verified_at, contacts.verified_at),
          found_from = coalesce(excluded.found_from, contacts.found_from),
          found_at = now()
    returning email
  ), stale as (
    update public.contacts ct set email_status = 'unknown'
     where ct.company_id = p_company_id
       and ct.email not in (select email from input)
       and ct.email_status <> 'unknown'
    returning 1
  )
  -- Postgres runs every data-modifying CTE (stale too) whether or not it is read.
  select count(*) into v_stored from upserted;

  select count(*) into v_valid from public.contacts
   where company_id = p_company_id and email_status = 'valid';
  v_status := case when v_valid > 0 then 'found' else 'not_found' end;

  perform public.finalize_company_lookup(p_company_id, v_status);
  return jsonb_build_object('stored', v_stored, 'valid', v_valid, 'status', v_status);
end;
$$;

revoke all on function public.save_company_lookup(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_company_lookup(uuid, jsonb) to service_role;
