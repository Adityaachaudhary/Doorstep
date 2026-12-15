"""
Feed and dashboard performance check (task T32). Applies supabase/migrations to an embedded Postgres, seeds
launch-scale data, and times the queries the jobs feed and the dashboard run, as a signed-in user under RLS.
    python scripts/perf-check.py            (same setup as scripts/test-migrations.py)
Seed: 100,000 jobs, 300 users with 400 matches each, plus one heavy user with 5,000 matches, 2,000 emails and
1,000 applications. Each query runs 5 times; the median is reported. Fails when a median is over its budget.
Local timings are a floor: the hosted database adds network time and has less CPU.
"""
import glob
import importlib.util
import json
import os
import statistics
import sys
import tempfile
import time
import uuid

import pgserver
import psycopg2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("tm", os.path.join(ROOT, "scripts", "test-migrations.py"))
tm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tm)

JOBS = 100_000
USERS = 300
MATCHES_PER_USER = 400
HEAVY_MATCHES = 5_000
HEAVY_EMAILS = 2_000
HEAVY_APPLICATIONS = 1_000
BUDGET_MS = 150  # per query, median, local

SEED = f"""
insert into public.companies (name, domain)
select 'Company ' || g, 'c' || g || '.test' from generate_series(1, 5000) g;

insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, location, country,
                         work_mode, job_type, experience_level, description, apply_url, posted_at, dedupe_hash, route)
select 'perf', 'api', g::text, c.id, c.name,
       (array['Data Analyst','Product Manager','Software Engineer','Marketing Lead','Business Analyst',
              'Designer','Sales Associate','Operations Analyst'])[1 + g % 8] || ' ' || (g % 97),
       (array['Bengaluru','Hyderabad','Delhi','Remote','New York','London'])[1 + g % 6],
       (array['in','in','in','in','us','gb'])[1 + g % 6],
       (array['remote','hybrid','onsite'])[1 + g % 3]::public.work_mode,
       (array['full_time','internship','contract'])[1 + g % 3]::public.job_type,
       (array['entry','mid','senior','student'])[1 + g % 4]::public.experience_level,
       repeat('Work with SQL, Python, dashboards and stakeholders on reporting. ', 20),
       'https://jobs.test/' || g, now() - make_interval(hours => g % 2000), 'perf-' || g,
       (array['outreach','direct_apply','pending'])[1 + g % 3]::public.job_route
  from generate_series(1, {JOBS}) g
  join public.companies c on c.domain = 'c' || (1 + g % 5000) || '.test';

insert into auth.users (id, email)
select gen_random_uuid(), 'perf' || g || '@x.test' from generate_series(1, {USERS}) g;

insert into public.job_matches (user_id, job_id, score, state, matched_at)
select u.id, j.id, (j.n * 7 + u.n) % 100, (array['new','new','saved','hidden'])[1 + (j.n + u.n) % 4]::public.match_state,
       now() - make_interval(mins => j.n::int)
  from (select id, row_number() over (order by id) n from auth.users) u
  cross join lateral (select id, row_number() over () n from public.jobs
                       offset (u.n * 211) % ({JOBS} - {MATCHES_PER_USER}) limit {MATCHES_PER_USER}) j;
"""


def heavy_seed(cur, heavy):
    cur.execute("insert into auth.users (id, email) values (%s, 'heavy@x.test')", (heavy,))
    cur.execute(f"""insert into public.job_matches (user_id, job_id, score, state)
                    select %s, id, (row_number() over ()) %% 100, 'new' from public.jobs limit {HEAVY_MATCHES}""", (heavy,))
    cur.execute("""insert into public.contacts (company_id, full_name, email, email_status, source)
                   select id, 'Contact', 'hr@' || domain, 'valid', 'mock' from public.companies""")
    cur.execute(f"""insert into public.outreach_messages
                      (user_id, job_id, contact_id, subject, body, status, approved_at, sent_at, updated_at)
                    select %s, x.job_id, x.contact_id, 'Subject', 'Body', x.status,
                           case when x.status in ('approved', 'sent', 'failed') then now() end,
                           case when x.status = 'sent' then now() end, x.updated_at
                      from (select j.id as job_id, ct.id as contact_id,
                                   (array['draft','approved','sent','failed','cancelled'])[1 + (row_number() over ()) %% 5]::public.outreach_status as status,
                                   now() - make_interval(mins => (row_number() over ())::int) as updated_at
                              from (select id, company_id from public.jobs where route = 'outreach' limit {HEAVY_EMAILS}) j
                              join public.contacts ct on ct.company_id = j.company_id) x""", (heavy,))
    cur.execute(f"""insert into public.direct_applications (user_id, job_id, status, updated_at)
                    select %s, id,
                           (array['preparing','ready_for_review','approved','applied','failed'])[1 + (row_number() over ()) %% 5]::public.direct_application_status,
                           now() - make_interval(mins => (row_number() over ())::int)
                      from public.jobs where route = 'direct_apply' limit {HEAVY_APPLICATIONS}""", (heavy,))


QUERIES = {
    "feed: first page, relevance (with tab counts)": "select public.job_feed('{}'::jsonb, null, 25)",
    "feed: first page, newest": """select public.job_feed('{"sort":"newest"}'::jsonb, null, 25)""",
    "feed: text search 'analyst'": """select public.job_feed('{"q":"analyst"}'::jsonb, null, 25)""",
    "feed: outreach tab + location + remote": """select public.job_feed('{"category":"outreach","locations":["Bengaluru"],"work_modes":["remote"]}'::jsonb, null, 25)""",
    "feed: page 3 (keyset)": None,  # built at run time from the cursor
    "feed: acted on": """select public.job_feed('{"status":"acted"}'::jsonb, null, 25)""",
    "dashboard: email count by status (x5)": "select status, count(*) from public.outreach_messages group by status",
    "dashboard: application count by status (x6)": "select status, count(*) from public.direct_applications group by status",
    "dashboard: email activity (20 newest)": """select o.id, o.status, o.updated_at, j.title, j.company_name
        from public.outreach_messages o join public.jobs j on j.id = o.job_id order by o.updated_at desc limit 20""",
    "dashboard: application activity (20 newest)": """select a.id, a.status, a.updated_at, j.title, j.company_name
        from public.direct_applications a join public.jobs j on j.id = a.job_id order by a.updated_at desc limit 20""",
    "dashboard: match count (not hidden)": "select count(*) from public.job_matches where state <> 'hidden'",
}


def timed(cur, sql, runs=5):
    times = []
    for _ in range(runs):
        start = time.perf_counter()
        cur.execute(sql)
        cur.fetchall()
        times.append((time.perf_counter() - start) * 1000)
    return statistics.median(times)


def main():
    tmp = tempfile.mkdtemp()
    server = pgserver.get_server(tmp, cleanup_mode="stop")
    conn = psycopg2.connect(server.get_uri())
    conn.autocommit = True
    cur = conn.cursor()
    cur.execute(tm.BOOTSTRAP)
    for path in sorted(glob.glob(os.path.join(ROOT, "supabase", "migrations", "*.sql"))):
        cur.execute(open(path).read())
    print("migrations applied; seeding ...")
    t0 = time.perf_counter()
    cur.execute(SEED)
    heavy = str(uuid.uuid4())
    heavy_seed(cur, heavy)
    cur.execute("analyze")
    print(f"seeded in {time.perf_counter() - t0:.0f} s")

    cur.execute("select set_config('request.jwt.claim.sub', %s, false)", (heavy,))
    cur.execute("set role authenticated")
    cur.execute("select public.job_feed('{}'::jsonb, null, 25)")
    first = cur.fetchone()[0]
    cur.execute("select public.job_feed('{}'::jsonb, %s::jsonb, 25)", (json.dumps(first["next"]),))
    second = cur.fetchone()[0]
    QUERIES["feed: page 3 (keyset)"] = "select public.job_feed('{}'::jsonb, '%s'::jsonb, 25)" % json.dumps(second["next"])

    slow = []
    print(f"\n{'query (heavy user, under RLS)':55} median ms")
    for name, sql in QUERIES.items():
        ms = timed(cur, sql)
        flag = "" if ms <= BUDGET_MS else "  OVER BUDGET"
        if flag:
            slow.append(name)
        print(f"{name:55} {ms:8.1f}{flag}")

    cur.execute("reset role")
    cur.execute("select count(*) from public.jobs")
    jobs = cur.fetchone()[0]
    cur.execute("select count(*) from public.job_matches")
    matches = cur.fetchone()[0]
    print(f"\n{jobs} jobs, {matches} matches, heavy user: {HEAVY_MATCHES} matches, {HEAVY_EMAILS} emails, "
          f"{HEAVY_APPLICATIONS} applications. Budget {BUDGET_MS} ms per query.")
    server.cleanup()
    if slow:
        print("Over budget:", ", ".join(slow))
        sys.exit(1)
    print("All queries within budget.")


if __name__ == "__main__":
    main()
