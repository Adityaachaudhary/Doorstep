-- Development seed data (runs on `supabase db reset`). Mirrors src/lib/jobs-sources/mock.ts.
-- Companies, contacts and jobs are shared reference data. Matches belong to a user, so after you create
-- your first account run:  select public.seed_dev_matches('<your user id>');
-- Contact emails use the reserved ".example" domain, so nothing can reach a real person.

insert into public.companies (name, domain, contact_lookup_status, contact_looked_up_at) values
  ('Acme Labs', 'acme-labs.example', 'found', now()),
  ('Northwind Systems', 'northwind.example', 'not_found', now()),
  ('Brightpath', 'brightpath.example', 'found', now()),
  ('Lumen Works', 'lumenworks.example', 'not_found', now()),
  ('Orchard Co', 'orchard.example', 'found', now()),
  ('Kestrel Cloud', 'kestrel.example', 'not_found', now()),
  ('Fieldstone', 'fieldstone.example', 'found', now()),
  ('Quanta Health', 'quantahealth.example', 'not_found', now()),
  ('Tidewater', 'tidewater.example', 'found', now()),
  ('Mosaic Apps', 'mosaicapps.example', 'not_found', now()),
  ('Paperboat', 'paperboat.example', 'found', now()),
  ('Harbor Retail', 'harborretail.example', 'not_found', now())
on conflict (domain) do nothing;

insert into public.contacts (company_id, full_name, title, email, email_status, source)
select c.id, v.full_name, v.title, v.email, 'valid', 'mock'
from (values
  ('acme-labs.example', 'Priya Nair', 'Head of Product', 'priya@acme-labs.example'),
  ('brightpath.example', 'Daniel Okafor', 'Engineering Manager', 'daniel@brightpath.example'),
  ('orchard.example', 'Mei Tanaka', 'Talent Partner', 'mei@orchard.example'),
  ('fieldstone.example', 'Priya Nair', 'Head of Product', 'priya@fieldstone.example'),
  ('tidewater.example', 'Daniel Okafor', 'Engineering Manager', 'daniel@tidewater.example'),
  ('paperboat.example', 'Mei Tanaka', 'Talent Partner', 'mei@paperboat.example')
) as v(domain, full_name, title, email)
join public.companies c on c.domain = v.domain
on conflict (company_id, email) do nothing;

with seed(source_job_id, domain, company_name, title, location, work_mode, job_type, experience_level, days_ago, description) as (
  values
  ('m1', 'acme-labs.example', 'Acme Labs', 'Product Analyst', 'Bengaluru, India', 'hybrid', 'full_time', 'entry', 1,
   'Analyse product usage with SQL and Python. Work with product managers. Dashboards, experimentation, stakeholder reporting.'),
  ('m2', 'northwind.example', 'Northwind Systems', 'Data Engineer', 'Remote', 'remote', 'full_time', 'mid', 2,
   'Build pipelines with Python, SQL and Airflow. Experience with cloud warehouses. 3 years of experience.'),
  ('m3', 'brightpath.example', 'Brightpath', 'Frontend Engineer', 'Hyderabad, India', 'onsite', 'full_time', 'mid', 4,
   'Build interfaces with React and TypeScript. Testing, accessibility and performance.'),
  ('m4', 'lumenworks.example', 'Lumen Works', 'Software Engineering Intern', 'Remote', 'remote', 'internship', 'student', 3,
   'Internship for students. Learn backend development with Node.js and PostgreSQL.'),
  ('m5', 'orchard.example', 'Orchard Co', 'Marketing Associate', 'Delhi, India', 'hybrid', 'full_time', 'entry', 6,
   'Content, campaigns and analytics. Excel, communication and social media.'),
  ('m6', 'kestrel.example', 'Kestrel Cloud', 'Senior Backend Engineer', 'Pune, India', 'hybrid', 'full_time', 'senior', 9,
   'Design services in Java and Spring Boot. Microservices, Kafka and PostgreSQL. 6+ years of experience.'),
  ('m7', 'fieldstone.example', 'Fieldstone', 'Business Analyst', 'Austin, USA', 'onsite', 'full_time', 'entry', 5,
   'Requirements, process mapping, SQL and reporting. Supports OPT candidates.'),
  ('m8', 'quantahealth.example', 'Quanta Health', 'Machine Learning Engineer', 'Remote', 'remote', 'full_time', 'mid', 7,
   'Train and deploy models with Python and PyTorch. MLOps and evaluation.'),
  ('m9', 'tidewater.example', 'Tidewater', 'Customer Success Manager', 'Mumbai, India', 'hybrid', 'full_time', 'mid', 12,
   'Own onboarding and renewals for SaaS customers. Communication and CRM tools.'),
  ('m10', 'mosaicapps.example', 'Mosaic Apps', 'Full Stack Developer', 'Remote', 'remote', 'contract', 'mid', 2,
   'Next.js, Supabase and Stripe. Short contract to build a customer portal.'),
  ('m11', 'paperboat.example', 'Paperboat', 'UX Designer', 'Gurugram, India', 'hybrid', 'full_time', 'mid', 15,
   'Design flows and prototypes in Figma. Research and usability testing.'),
  ('m12', 'harborretail.example', 'Harbor Retail', 'Data Analyst', 'Remote', 'remote', 'full_time', 'entry', 1,
   'SQL, Excel and dashboards for retail operations. Python is a plus.')
)
insert into public.jobs (
  source, source_kind, source_job_id, company_id, company_name, title, location, work_mode, job_type,
  experience_level, description, apply_url, posted_at, dedupe_hash, route, route_updated_at, raw
)
select
  'mock', 'api', s.source_job_id, c.id, s.company_name, s.title, s.location,
  s.work_mode::public.work_mode, s.job_type::public.job_type, s.experience_level::public.experience_level,
  s.description, 'https://' || s.domain || '/careers/' || s.source_job_id,
  now() - make_interval(days => s.days_ago),
  encode(sha256(convert_to(
    lower(regexp_replace(trim(s.company_name), '\s+', ' ', 'g')) || '|' ||
    lower(regexp_replace(trim(s.title), '\s+', ' ', 'g')) || '|' ||
    lower(regexp_replace(trim(s.location), '\s+', ' ', 'g')), 'UTF8')), 'hex'),
  case when exists (
      select 1 from public.contacts ct where ct.company_id = c.id and ct.email_status = 'valid')
    then 'outreach'::public.job_route else 'direct_apply'::public.job_route end,
  now(),
  jsonb_build_object('fixture', s.source_job_id)
from seed s
join public.companies c on c.domain = s.domain
on conflict (source, source_job_id) do nothing;

-- Dev helper: give a user a feed of all seeded jobs (scores are illustrative).
create or replace function public.seed_dev_matches(p_user_id uuid) returns int
language plpgsql set search_path = public as $$
declare v_count int;
begin
  insert into public.job_matches (user_id, job_id, score)
  select p_user_id, j.id, 40 + (abs(hashtext(j.id::text)) % 56)
  from public.jobs j where j.source = 'mock'
  on conflict (user_id, job_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.seed_dev_matches(uuid) from public, anon, authenticated;
grant execute on function public.seed_dev_matches(uuid) to service_role;
