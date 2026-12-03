-- Part 3: resumes, LinkedIn data, ATS checks, and the private documents bucket.

create table public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  file_path text not null,
  original_filename text not null,
  mime_type text not null,
  parsed_text text not null default '',
  structured jsonb not null default '{}'::jsonb,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index resumes_one_primary_per_user on public.resumes (user_id) where is_primary;
create index resumes_user_id_idx on public.resumes (user_id);
create trigger resumes_set_updated_at before update on public.resumes
  for each row execute function public.set_updated_at();

create table public.linkedin_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('url', 'pdf', 'export', 'paste')),
  source_url text,                    -- the LinkedIn profile URL when source = 'url'
  file_path text,
  parsed_text text not null default '',
  structured jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  imported_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index linkedin_imports_one_active_per_user on public.linkedin_imports (user_id) where is_active;
create index linkedin_imports_user_id_idx on public.linkedin_imports (user_id);

-- ats_checks references jobs, so it is created in part 4 after the jobs table.

-- Private bucket for uploads and generated documents.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents', 'documents', false, 5242880,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
    'text/csv'
  ]
)
on conflict (id) do nothing;

-- Owners read their own files. Owners upload only to resume/ and linkedin/. generated/ is written by service code.
create policy documents_select_own on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy documents_insert_own on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.foldername(name))[2] in ('resume', 'linkedin')
  );

create policy documents_delete_own on storage.objects for delete to authenticated
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.foldername(name))[2] in ('resume', 'linkedin')
  );
