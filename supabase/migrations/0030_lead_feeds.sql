-- Part 30: signal feeds for company leads (task T38, D-066).
-- The feeds (YC directory, Hacker News "Who is hiring?" posts by founders, funding news, Product Hunt) run in
-- the refresh-leads Edge Function and hand their signals here. A signal with a domain finds or creates the
-- company by domain; one without a domain (news headlines, launches) only attaches to a company Doorstep
-- already knows, by exact name, and only when one company has that name. upsert_company_lead (0029) keeps one
-- lead per company with its newest signal, so the same company from two feeds is one lead.
-- Safe to run twice.

create index if not exists companies_lower_name_idx on public.companies (lower(name));

create or replace function public.ingest_company_leads(p_leads jsonb)
returns table (saved int, skipped int) language plpgsql set search_path = public as $$
declare
  l jsonb;
  v_company uuid;
  v_domain text;
  v_name text;
  v_saved int := 0;
  v_skipped int := 0;
begin
  for l in select value from jsonb_array_elements(coalesce(p_leads, '[]'::jsonb)) loop
    v_domain := nullif(lower(btrim(coalesce(l->>'domain', ''))), '');
    v_name := nullif(left(btrim(coalesce(l->>'company_name', '')), 200), '');
    v_company := null;
    if v_domain is not null then
      if v_domain !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      select c.id into v_company from public.companies c where c.domain = v_domain;
      if v_company is null and v_name is not null then
        insert into public.companies (name, domain) values (v_name, v_domain)
          on conflict (domain) do nothing
          returning id into v_company;
        if v_company is null then
          select c.id into v_company from public.companies c where c.domain = v_domain;
        end if;
      end if;
    elsif v_name is not null then
      select min(c.id::text)::uuid into v_company
        from public.companies c
       where lower(c.name) = lower(v_name)
      having count(*) = 1;
    end if;
    if v_company is null then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    begin
      perform public.upsert_company_lead(l || jsonb_build_object('company_id', v_company));
      v_saved := v_saved + 1;
    exception when check_violation or not_null_violation or invalid_datetime_format
                   or datetime_field_overflow or invalid_text_representation then
      -- A malformed signal (no date, a bad link, an over-long line) is skipped, not fatal for the batch.
      v_skipped := v_skipped + 1;
    end;
  end loop;
  return query select v_saved, v_skipped;
end;
$$;

revoke all on function public.ingest_company_leads(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_company_leads(jsonb) to service_role;
