-- EXAMPLE ONLY (not a migration). Schedules Edge Functions with pg_cron and pg_net.
-- 1. Enable the pg_cron and pg_net extensions in the Supabase dashboard.
-- 2. Store the project URL and cron secret in Vault, then adjust the names below.
--    select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--    select vault.create_secret('<same value as the CRON_SECRET function secret>', 'cron_secret');
-- 3. Run this file in the SQL editor once per environment.

create or replace function public.invoke_edge_function(p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  v_secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret');
begin
  perform net.http_post(
    url := v_url || '/functions/v1/' || p_name,
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb
  );
end;
$$;
revoke all on function public.invoke_edge_function(text) from public, anon, authenticated;

select cron.schedule('run-job-search',      '* * * * *',   $$select public.invoke_edge_function('run-job-search')$$);
select cron.schedule('lookup-contacts',     '* * * * *',   $$select public.invoke_edge_function('lookup-contacts')$$);
select cron.schedule('prepare-application', '* * * * *',   $$select public.invoke_edge_function('prepare-application')$$);
select cron.schedule('send-outreach',       '*/5 * * * *', $$select public.invoke_edge_function('send-outreach')$$);
-- sync-jobs reads one board per source per call (T13); a full sweep takes about 10 calls and repeats every 3 hours.
select cron.schedule('sync-jobs',           '*/10 * * * *', $$select public.invoke_edge_function('sync-jobs')$$);
-- refresh-company-boards (T35) finds public ATS boards for new companies and re-checks known ones.
select cron.schedule('refresh-company-boards', '*/5 * * * *', $$select public.invoke_edge_function('refresh-company-boards')$$);
-- Once a day it also imports YC companies that are hiring (pg_net sends the task in the body).
select cron.schedule('import-yc-companies', '17 3 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/refresh-company-boards',
    headers := jsonb_build_object('content-type', 'application/json',
                                  'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"task":"import-yc"}'::jsonb)
$$);
-- refresh-leads (T38) reads the signal feeds listed in LEAD_FEEDS_ENABLED once a day and saves company leads.
select cron.schedule('refresh-leads',       '41 3 * * *', $$select public.invoke_edge_function('refresh-leads')$$);
-- schedule-followups (T39) writes due follow-ups as drafts for the user to approve; it never sends.
select cron.schedule('schedule-followups',  '*/15 * * * *', $$select public.invoke_edge_function('schedule-followups')$$);
-- send-digest (T42) emails each user the jobs matched since their last digest, once a day (08:30 in India).
-- It sends nothing until a transactional email provider is approved and its secrets are set.
select cron.schedule('send-digest',         '0 3 * * *', $$select public.invoke_edge_function('send-digest')$$);
-- ops-alerts (T32) posts failed background work to ALERT_WEBHOOK_URL.
select cron.schedule('ops-alerts',          '*/15 * * * *', $$select public.invoke_edge_function('ops-alerts')$$);
