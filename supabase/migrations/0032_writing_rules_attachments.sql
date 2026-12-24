-- Part 32: writing rules and the resume attachment (task T41, D-068).
-- Writing rules: short notes the user saves from the draft editor ("Sign off as Asha", "I relocate to Pune
-- in March", "Never say passionate"). One rule per kind: a new rule of a kind replaces the old one. The draft
-- prompt follows them and the draft check counts them as true facts about the user.
-- Resume attachment: with attach_resume on, a new first email is marked to carry the resume. When the user
-- approves it, the web app stores a PDF (the uploaded resume when it is a PDF of at most 2 MB, otherwise one
-- made from the structured resume) and records its path here; send-outreach attaches that file. Follow-ups
-- never carry an attachment (they answer the first email in its thread).
-- Safe to run twice.

-- 1. Writing rules, owner only.
create table if not exists public.user_writing_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('sign_off', 'fact', 'avoid', 'subject_style', 'other')),
  text text not null check (char_length(btrim(text)) between 1 and 300 and text !~ '[\r\n]'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, kind)
);
drop trigger if exists user_writing_rules_set_updated_at on public.user_writing_rules;
create trigger user_writing_rules_set_updated_at before update on public.user_writing_rules
  for each row execute function public.set_updated_at();

alter table public.user_writing_rules enable row level security;
revoke all on public.user_writing_rules from anon, authenticated;
grant select, insert, update, delete on public.user_writing_rules to authenticated;
drop policy if exists user_writing_rules_select_own on public.user_writing_rules;
create policy user_writing_rules_select_own on public.user_writing_rules
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists user_writing_rules_insert_own on public.user_writing_rules;
create policy user_writing_rules_insert_own on public.user_writing_rules
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists user_writing_rules_update_own on public.user_writing_rules;
create policy user_writing_rules_update_own on public.user_writing_rules
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists user_writing_rules_delete_own on public.user_writing_rules;
create policy user_writing_rules_delete_own on public.user_writing_rules
  for delete to authenticated using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.user_writing_rules to service_role;

-- 2. The setting, and per email: whether it carries the resume, and the stored file once approved.
alter table public.candidate_profiles add column if not exists attach_resume boolean not null default false;
grant update (attach_resume) on public.candidate_profiles to authenticated;

alter table public.outreach_messages add column if not exists attach_resume boolean not null default false;
alter table public.outreach_messages add column if not exists attachment_path text;
alter table public.outreach_messages add column if not exists attachment_name text;
alter table public.outreach_messages add column if not exists attachment_bytes int;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'outreach_attachment_valid') then
    alter table public.outreach_messages add constraint outreach_attachment_valid check (
      (attachment_path is null and attachment_name is null and attachment_bytes is null)
      or (attach_resume and type = 'initial'
          and attachment_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._/-]{1,200}$'
          and attachment_path !~ '\.\.'
          and attachment_name ~ '^[A-Za-z0-9 ._()-]{1,100}\.pdf$'
          and attachment_bytes between 1 and 2097152));
  end if;
end;
$$;

-- 3. The web app records the PDF for a draft about to be approved. Only the owner's draft first email that
--    is marked to carry the resume, and only a file in the owner's own storage folder.
create or replace function public.set_outreach_attachment(p_user_id uuid, p_id uuid, p_path text, p_name text,
                                                          p_bytes int)
returns boolean language plpgsql set search_path = public as $$
begin
  if p_path is null or split_part(p_path, '/', 1) <> p_user_id::text or p_path ~ '\.\.' then
    raise exception 'bad_attachment_path' using errcode = '22023';
  end if;
  update public.outreach_messages
     set attachment_path = p_path, attachment_name = p_name, attachment_bytes = p_bytes
   where id = p_id and user_id = p_user_id and status = 'draft' and type = 'initial' and attach_resume;
  return found;
end;
$$;

-- 4. What send-outreach attaches to a claimed email: nothing, or the stored file. attach_resume without a
--    file means the file is missing, and the email must not go out without the resume it mentions.
create or replace function public.outreach_attachment(p_id uuid)
returns table (attach boolean, path text, name text, bytes int)
language sql stable set search_path = public as $$
  select m.attach_resume and m.type = 'initial', m.attachment_path, m.attachment_name, m.attachment_bytes
    from public.outreach_messages m
   where m.id = p_id and m.status = 'sending';
$$;

-- 5. A failure text for a missing attachment (0021's list plus one reason).
create or replace function public.outreach_failure_text(p_code text)
returns text language sql immutable set search_path = public as $$
  select case p_code
    when 'send_unknown' then 'We could not confirm whether Gmail sent it. Check the Sent folder in your Gmail before you try again.'
    when 'gmail_auth' then 'Your Gmail connection stopped working. Nothing was sent. Reconnect Gmail in Settings, then try again.'
    when 'gmail_not_connected' then 'Gmail was not connected when it was due. Nothing was sent. Connect Gmail in Settings, then try again.'
    when 'recipient_blocked' then 'This address can no longer be contacted. Nothing was sent.'
    when 'plan_no_sending' then 'Your plan does not include sending. Nothing was sent.'
    when 'monthly_limit' then 'You reached this month''s sending limit. Nothing was sent.'
    when 'attachment_unavailable' then 'Your resume could not be attached. Nothing was sent. Open the email and approve it again.'
    else 'Nothing was sent. You can try again.'
  end;
$$;

-- Editing a draft back from approved clears the stored file; the next approval stores a fresh one.
create or replace function public.clear_outreach_attachment() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'draft' and old.status <> 'draft' then
    new.attachment_path := null;
    new.attachment_name := null;
    new.attachment_bytes := null;
  end if;
  return new;
end;
$$;
drop trigger if exists outreach_clear_attachment on public.outreach_messages;
create trigger outreach_clear_attachment before update of status on public.outreach_messages
  for each row execute function public.clear_outreach_attachment();

revoke all on function public.set_outreach_attachment(uuid, uuid, text, text, int) from public, anon, authenticated;
revoke all on function public.outreach_attachment(uuid) from public, anon, authenticated;
revoke all on function public.outreach_failure_text(text) from public, anon, authenticated;
revoke all on function public.clear_outreach_attachment() from public, anon, authenticated;
grant execute on function public.set_outreach_attachment(uuid, uuid, text, text, int) to service_role;
grant execute on function public.outreach_attachment(uuid) to service_role;
grant execute on function public.outreach_failure_text(text) to service_role;
