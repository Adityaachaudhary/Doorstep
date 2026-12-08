-- Part 11: each Apply directly application keeps its own copy of the resume it was prepared from (D-032).
-- V1 keeps one resume per user and a new upload deletes the old one (D-031). Before this migration the
-- `on delete restrict` link from direct_applications blocked that delete once the user had applied anywhere.

-- 1. The copy: file name, extracted text and structured resume at the time the application was prepared.
--    Written only by create_direct_application (service role). Users can read it (table select grant)
--    but have no update grant on it.
alter table public.direct_applications
  add column resume_snapshot jsonb not null default '{}'::jsonb;

-- 2. Deleting a resume no longer fails; the application keeps its snapshot and loses only the link.
alter table public.direct_applications drop constraint direct_applications_resume_id_fkey;
alter table public.direct_applications alter column resume_id drop not null;
alter table public.direct_applications
  add constraint direct_applications_resume_id_fkey
  foreign key (resume_id) references public.resumes (id) on delete set null;

-- 3. Take the snapshot when the application is created, and again when a failed or cancelled one is
--    prepared afterwards (the same rule that already replaces resume_id).
create or replace function public.create_direct_application(p_user_id uuid, p_job_id uuid, p_resume_id uuid)
returns public.direct_applications language plpgsql
set search_path = public
as $$
declare v_job public.jobs; v_resume public.resumes; v_snapshot jsonb; v_row public.direct_applications;
begin
  select * into v_job from public.jobs where id = p_job_id and is_active;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.route <> 'direct_apply' then raise exception 'job_not_direct_apply'; end if;
  if not exists (select 1 from public.job_matches where user_id = p_user_id and job_id = p_job_id) then
    raise exception 'job_not_in_feed';
  end if;
  select * into v_resume from public.resumes where id = p_resume_id and user_id = p_user_id;
  if not found then raise exception 'resume_not_found'; end if;

  v_snapshot := jsonb_build_object(
    'resume_id', v_resume.id,
    'original_filename', v_resume.original_filename,
    'mime_type', v_resume.mime_type,
    'parsed_text', v_resume.parsed_text,
    'structured', v_resume.structured,
    'taken_at', now()
  );

  insert into public.direct_applications (user_id, job_id, resume_id, resume_snapshot, status)
  values (p_user_id, p_job_id, p_resume_id, v_snapshot, 'preparing')
  on conflict (user_id, job_id) do update set
    status = case when direct_applications.status in ('failed', 'cancelled') then 'preparing'
                  else direct_applications.status end,
    resume_id = case when direct_applications.status in ('failed', 'cancelled') then excluded.resume_id
                     else direct_applications.resume_id end,
    resume_snapshot = case when direct_applications.status in ('failed', 'cancelled') then excluded.resume_snapshot
                           else direct_applications.resume_snapshot end,
    failure_reason = case when direct_applications.status in ('failed', 'cancelled') then null
                          else direct_applications.failure_reason end,
    processing_started_at = case when direct_applications.status in ('failed', 'cancelled') then null
                                 else direct_applications.processing_started_at end,
    docs_approved_at = case when direct_applications.status in ('failed', 'cancelled') then null
                            else direct_applications.docs_approved_at end
  returning * into v_row;
  return v_row;
end;
$$;
