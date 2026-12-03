-- Part 9: flat view for the jobs feed (one table to filter, search and sort).
-- security_invoker makes the view run with the caller's privileges, so RLS on job_matches and jobs still applies.

create view public.user_feed with (security_invoker = true) as
select
  jm.user_id,
  jm.job_id,
  jm.score,
  jm.state,
  jm.matched_at,
  j.title,
  j.company_name,
  j.location,
  j.country,
  j.work_mode,
  j.job_type,
  j.experience_level,
  j.route,
  j.posted_at,
  j.search_vector
from public.job_matches jm
join public.jobs j on j.id = jm.job_id
where j.is_active;

grant select on public.user_feed to authenticated;
