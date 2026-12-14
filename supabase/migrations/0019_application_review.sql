-- Part 19: the review screen for Apply directly applications (task T19, appflow.md 9).
-- Safe to run more than once: every statement replaces what it creates.
--
-- 1. Saving the review: the user's edited resume and cover letter, with the flags refreshed by the server, in one
--    statement and only while the application is ready_for_review. Service role only (the server checks the
--    user and passes their id).
create or replace function public.save_application_review(
  p_user_id uuid,
  p_id uuid,
  p_tailored_resume jsonb,
  p_cover_letter text,
  p_ai_flags jsonb
) returns boolean language plpgsql set search_path = public as $$
begin
  if jsonb_typeof(p_tailored_resume) is distinct from 'object'
     or jsonb_typeof(p_ai_flags) is distinct from 'object'
     or jsonb_typeof(p_ai_flags -> 'items') is distinct from 'array'
     or coalesce(btrim(p_cover_letter), '') = '' then
    raise exception 'invalid_review' using errcode = '22023';
  end if;

  update public.direct_applications
     set tailored_resume = p_tailored_resume,
         cover_letter = p_cover_letter,
         ai_flags = p_ai_flags
   where id = p_id and user_id = p_user_id and status = 'ready_for_review';
  return found;
end;
$$;

-- 2. Number of flags still needing the user: a number or name the AI added that was neither edited away nor
--    dismissed. Skill flags only report a skill that was already left out, so they never count.
create or replace function public.open_application_flags(p_ai_flags jsonb)
returns int language sql immutable set search_path = public as $$
  select count(*)::int
    from jsonb_array_elements(
           case when jsonb_typeof(p_ai_flags -> 'items') = 'array' then p_ai_flags -> 'items' else '[]'::jsonb end
         ) as f
   where f ->> 'kind' in ('number', 'name')
     and coalesce(f ->> 'dismissed', 'false') <> 'true';
$$;

-- 3. Approval (replaces 0008): also refused while flags are open (appflow.md 9.3: flags must be resolved or
--    dismissed before approval).
create or replace function public.approve_direct_application(p_user_id uuid, p_id uuid)
returns public.direct_applications language plpgsql set search_path = public as $$
declare v_row public.direct_applications;
begin
  select * into v_row from public.direct_applications
   where id = p_id and user_id = p_user_id
   for update;
  if not found or v_row.status <> 'ready_for_review' then raise exception 'invalid_transition'; end if;
  if public.open_application_flags(v_row.ai_flags) > 0 then raise exception 'open_flags'; end if;

  update public.direct_applications
     set status = 'approved', docs_approved_at = now()
   where id = p_id
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.save_application_review(uuid, uuid, jsonb, text, jsonb) from public, anon, authenticated;
revoke all on function public.open_application_flags(jsonb) from public, anon, authenticated;
revoke all on function public.approve_direct_application(uuid, uuid) from public, anon, authenticated;
grant execute on function public.save_application_review(uuid, uuid, jsonb, text, jsonb) to service_role;
grant execute on function public.open_application_flags(jsonb) to service_role;
grant execute on function public.approve_direct_application(uuid, uuid) to service_role;
