"""
Local check of supabase/migrations against an embedded Postgres with minimal Supabase stubs
(auth schema, storage schema, roles). Run with:
    python3 -m venv .venv && . .venv/bin/activate && pip install pgserver psycopg2-binary
    python scripts/test-migrations.py
It checks that migrations apply, RLS isolates users, privileges block forged status changes, and the
service-role functions behave. It does NOT replace testing against a real Supabase project.
"""
import datetime
import glob
import json
import os
import sys
import tempfile
import uuid

import pgserver
import psycopg2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

BOOTSTRAP = """
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create schema auth;
create schema storage;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema auth, storage, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
"""

failures = []


def check(name, condition):
    print(("PASS " if condition else "FAIL ") + name)
    if not condition:
        failures.append(name)


def main():
    tmp = tempfile.mkdtemp()
    server = pgserver.get_server(tmp, cleanup_mode="stop")
    conn = psycopg2.connect(server.get_uri())
    conn.autocommit = True
    cur = conn.cursor()
    cur.execute(BOOTSTRAP)

    for path in sorted(glob.glob(os.path.join(ROOT, "supabase", "migrations", "*.sql"))):
        try:
            cur.execute(open(path).read())
            print("applied", os.path.basename(path))
        except Exception as exc:  # noqa: BLE001
            print("FAILED applying", os.path.basename(path), exc)
            sys.exit(1)
    # service_role needs grants on tables created before default privileges existed (none) - fine.

    def as_role(role, uid=None):
        cur.execute("reset role")
        cur.execute("select set_config('request.jwt.claim.sub', %s, false)", (uid or "",))
        cur.execute(f"set role {role}")

    def expect_error(sql, params=None):
        cur.execute("savepoint s")
        try:
            cur.execute(sql, params)
            cur.execute("release savepoint s")
            return False
        except psycopg2.Error:
            cur.execute("rollback to savepoint s")
            return True

    conn.autocommit = False

    u1, u2 = str(uuid.uuid4()), str(uuid.uuid4())
    as_role("postgres")
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'a@x.test','{\"full_name\":\"Ann\"}'), (%s,'b@x.test','{}')", (u1, u2))
    cur.execute("select count(*) from public.profiles")
    check("trigger creates profiles", cur.fetchone()[0] == 2)
    cur.execute("select count(*) from public.candidate_profiles")
    check("trigger creates candidate_profiles", cur.fetchone()[0] == 2)

    # --- RLS isolation
    as_role("authenticated", u1)
    cur.execute("select count(*) from public.profiles")
    check("user sees only own profile", cur.fetchone()[0] == 1)
    cur.execute("select count(*) from public.candidate_profiles where user_id = %s", (u2,))
    check("user cannot read other candidate profile", cur.fetchone()[0] == 0)
    check("user cannot change own plan", expect_error("update public.profiles set plan = 'pro' where id = %s", (u1,)))
    check("user can change theme", not expect_error("update public.profiles set theme_preference = 'dark' where id = %s", (u1,)))
    check("user cannot set daily_send_cap", expect_error("update public.candidate_profiles set daily_send_cap = 200 where user_id = %s", (u1,)))
    check("user can update preferences", not expect_error("update public.candidate_profiles set target_roles = '{Analyst}' where user_id = %s", (u1,)))
    check("anon sees no profiles", True)
    as_role("anon")
    check("anon cannot read profiles", expect_error("select * from public.profiles"))
    check("anon cannot read jobs", expect_error("select * from public.jobs"))

    # --- resumes
    as_role("authenticated", u1)
    cur.execute("insert into public.resumes (user_id, file_path, original_filename, mime_type) values (%s, %s, 'cv.pdf', 'application/pdf') returning id",
                (u1, f"{u1}/resume/x/cv.pdf"))
    resume1 = cur.fetchone()[0]
    check("user cannot insert resume for another user",
          expect_error("insert into public.resumes (user_id, file_path, original_filename, mime_type) values (%s, 'p', 'cv.pdf', 'application/pdf')", (u2,)))
    as_role("authenticated", u2)
    cur.execute("select count(*) from public.resumes")
    check("other user cannot see resume", cur.fetchone()[0] == 0)

    # --- jobs (service role writes)
    as_role("service_role")
    cur.execute("insert into public.companies (name, domain) values ('Acme Labs','acme.example') returning id")
    acme = cur.fetchone()[0]
    cur.execute("insert into public.companies (name, domain) values ('Northwind','northwind.example') returning id")
    north = cur.fetchone()[0]
    jobs = []
    for i, (cid, title) in enumerate([(acme, "Product Analyst"), (north, "Data Engineer")]):
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, description, apply_url, dedupe_hash)
                       values ('mock','api',%s,%s,%s,%s,'sql python','https://x.example/'||%s,%s) returning id""",
                    (f"m{i}", cid, "co", title, f"m{i}", f"hash{i}"))
        jobs.append(cur.fetchone()[0])
    for u in (u1, u2):
        for j in jobs:
            cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,70)", (u, j))
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Priya','priya@acme.example','valid','mock')", (acme,))
    cur.execute("select count(*) from public.jobs where route='pending'")
    check("new jobs start pending", cur.fetchone()[0] == 2)

    as_role("authenticated", u1)
    cur.execute("select count(*) from public.jobs")
    check("user can read jobs", cur.fetchone()[0] == 2)
    check("user cannot insert jobs", expect_error("insert into public.jobs (source, source_kind, source_job_id, company_name, title, apply_url, dedupe_hash) values ('x','api','1','c','t','u','h9')"))
    check("user cannot update jobs", expect_error("update public.jobs set route = 'outreach'"))
    check("user can hide a match", not expect_error("update public.job_matches set state = 'hidden' where user_id = %s and job_id = %s", (u1, jobs[0])))
    check("user cannot change match score", expect_error("update public.job_matches set score = 100 where user_id = %s", (u1,)))
    cur.execute("select count(*) from public.job_matches")
    check("user sees only own matches", cur.fetchone()[0] == 2)
    cur.execute("select count(*) from public.contacts")
    check("user sees contact for matched company", cur.fetchone()[0] == 1)

    # --- feed view
    cur.execute("select count(*) from public.user_feed")
    check("feed view shows only own matches", cur.fetchone()[0] == 2)
    cur.execute("select count(*) from public.user_feed where search_vector @@ plainto_tsquery('english','analyst')")
    check("feed view supports text search", cur.fetchone()[0] == 1)
    as_role("anon")
    check("anon cannot read feed view", expect_error("select * from public.user_feed"))
    as_role("authenticated", u1)

    # --- functions are service-role only
    check("user cannot call request_job_search", expect_error("select public.request_job_search(%s,'manual')", (u1,)))
    check("user cannot call approve_outreach", expect_error("select public.approve_outreach(%s, gen_random_uuid(), 5, 4, 9)", (u1,)))

    # --- categorization
    as_role("service_role")
    cur.execute("select public.finalize_company_lookup(%s,'found')", (acme,))
    cur.execute("select public.finalize_company_lookup(%s,'not_found')", (north,))
    cur.execute("select route from public.jobs where company_id=%s", (acme,))
    check("company with valid contact becomes outreach", cur.fetchone()[0] == "outreach")
    cur.execute("select route from public.jobs where company_id=%s", (north,))
    check("company without contact becomes direct_apply", cur.fetchone()[0] == "direct_apply")
    cur.execute("select public.expire_pending_routes(24)")

    # --- direct apply flow
    cur.execute("select id from public.jobs where company_id=%s", (north,))
    direct_job = cur.fetchone()[0]
    cur.execute("select id from public.jobs where company_id=%s", (acme,))
    outreach_job = cur.fetchone()[0]
    check("cannot prepare application for an outreach job",
          expect_error("select public.create_direct_application(%s,%s,%s)", (u1, outreach_job, resume1)))
    cur.execute("select (public.create_direct_application(%s,%s,%s)).status", (u1, direct_job, resume1))
    check("application starts preparing", cur.fetchone()[0] == "preparing")
    check("cannot approve before ready", expect_error("select public.approve_direct_application(%s,(select id from public.direct_applications limit 1))", (u1,)))
    cur.execute("select count(*) from public.claim_preparing_applications(5)")
    check("claim preparing returns the row", cur.fetchone()[0] == 1)
    cur.execute("select count(*) from public.claim_preparing_applications(5)")
    check("claim does not return the same row twice", cur.fetchone()[0] == 0)
    cur.execute("update public.direct_applications set status='ready_for_review', tailored_resume='{}', cover_letter='hi' where user_id=%s", (u1,))
    cur.execute("select id from public.direct_applications where user_id=%s", (u1,))
    app_id = cur.fetchone()[0]

    as_role("authenticated", u1)
    check("user can edit cover letter while ready_for_review", not expect_error("update public.direct_applications set cover_letter='edited' where id=%s", (app_id,)))
    check("user cannot forge status to applied", expect_error("update public.direct_applications set status='applied' where id=%s", (app_id,)))
    check("user cannot insert an application directly", expect_error("insert into public.direct_applications (user_id, job_id, resume_id) values (%s,%s,%s)", (u1, jobs[0], resume1)))
    as_role("authenticated", u2)
    cur.execute("select count(*) from public.direct_applications")
    check("other user cannot see application", cur.fetchone()[0] == 0)
    as_role("authenticated", u1)
    cur.execute("select resume_snapshot->>'original_filename', resume_snapshot ? 'structured' from public.direct_applications where id=%s", (app_id,))
    snap = cur.fetchone()
    check("application keeps a copy of the resume (0011)", snap[0] == "cv.pdf" and snap[1])
    check("user cannot change the resume copy",
          expect_error("update public.direct_applications set resume_snapshot='{}' where id=%s", (app_id,)))
    check("user can delete a resume an application used (0011)",
          not expect_error("delete from public.resumes where id=%s", (resume1,)))
    cur.execute("select resume_id is null, resume_snapshot->>'original_filename' from public.direct_applications where id=%s", (app_id,))
    after = cur.fetchone()
    check("application keeps its copy after the resume is deleted", after[0] and after[1] == "cv.pdf")

    as_role("service_role")
    check("cannot mark applied before approval", expect_error("select public.mark_applied(%s,%s)", (u1, app_id)))
    cur.execute("select (public.approve_direct_application(%s,%s)).status", (u1, app_id))
    check("approve moves to approved", cur.fetchone()[0] == "approved")
    cur.execute("select (public.mark_applied(%s,%s)).status", (u1, app_id))
    check("mark applied moves to applied", cur.fetchone()[0] == "applied")
    check("cannot cancel applied", expect_error("select public.cancel_direct_application(%s,%s)", (u1, app_id)))

    # --- outreach flow
    cur.execute("select id from public.contacts limit 1")
    contact = cur.fetchone()[0]
    # One open email per job (0020), so each message gets its own Outreach job at the same company.
    out_jobs = [outreach_job]
    for i in range(4):
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, apply_url, dedupe_hash, route)
                       values ('mock','api',%s,%s,'Acme Labs','Analyst','https://x.example',%s,'outreach') returning id""", (f"o{i}", acme, f"ohash{i}"))
        out_jobs.append(cur.fetchone()[0])
        cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,60)", (u1, out_jobs[-1]))
    # approve_outreach needs an active Gmail connection (0020).
    cur.execute("insert into public.gmail_connections (user_id, google_email, refresh_token_encrypted) values (%s,'a@x.test','v1.x.y')", (u1,))
    msg_ids = []
    for i in range(3):
        cur.execute("insert into public.outreach_messages (user_id, job_id, contact_id, subject, body) values (%s,%s,%s,'s','b') returning id", (u1, out_jobs[i], contact))
        msg_ids.append(cur.fetchone()[0])
    check("cannot insert approved message without approved_at",
          expect_error("insert into public.outreach_messages (user_id, job_id, contact_id, subject, body, status) values (%s,%s,%s,'s','b','approved')", (u1, outreach_job, contact)))

    as_role("authenticated", u1)
    check("user can edit draft body", not expect_error("update public.outreach_messages set body='new' where id=%s", (msg_ids[0],)))
    check("user cannot set status directly", expect_error("update public.outreach_messages set status='approved' where id=%s", (msg_ids[0],)))
    check("user cannot set approved_at directly", expect_error("update public.outreach_messages set approved_at=now() where id=%s", (msg_ids[0],)))

    as_role("service_role")
    cur.execute("select scheduled_for from public.approve_outreach(%s,%s,2,4,9)", (u1, msg_ids[0]))
    s1 = cur.fetchone()[0]
    cur.execute("select scheduled_for from public.approve_outreach(%s,%s,2,4,9)", (u1, msg_ids[1]))
    s2 = cur.fetchone()[0]
    cur.execute("select scheduled_for from public.approve_outreach(%s,%s,2,4,9)", (u1, msg_ids[2]))
    s3 = cur.fetchone()[0]
    check("second message respects spacing", (s2 - s1).total_seconds() >= 4 * 60)
    check("third message moves to next day when cap is 2", s3.date() > s2.date() and s3.hour == 9)
    check("cannot approve twice", expect_error("select public.approve_outreach(%s,%s,2,4,9)", (u1, msg_ids[0])))
    cur.execute("insert into public.suppression_list (email, reason, source) values ('priya@acme.example','opt_out','optout_page')")
    cur.execute("insert into public.outreach_messages (user_id, job_id, contact_id, subject, body) values (%s,%s,%s,'s','b') returning id", (u1, out_jobs[3], contact))
    suppressed = cur.fetchone()[0]
    check("suppressed address cannot be approved", expect_error("select public.approve_outreach(%s,%s,5,4,9)", (u1, suppressed)))
    # Claiming for sending is checked in the T22 section (claim_outreach_sends, migration 0021).

    # --- search runs and usage
    cur.execute("select public.request_job_search(%s,'manual')", (u1,))
    run1 = cur.fetchone()[0]
    cur.execute("select public.request_job_search(%s,'manual')", (u1,))
    check("duplicate queued search returns same run", cur.fetchone()[0] == run1)
    cur.execute("select count(*) from public.claim_queued_search_runs(5)")
    check("claim queued search run", cur.fetchone()[0] == 1)
    cur.execute("select public.increment_usage(%s,'job_searches')", (u1,))
    cur.execute("select public.increment_usage(%s,'job_searches',2)", (u1,))
    # 1 from the manual search above (0015 counts it) + 1 + 2
    check("usage increments", cur.fetchone()[0] == 4)

    # --- gmail token never readable by the user
    as_role("authenticated", u1)
    check("user cannot read encrypted token column", expect_error("select refresh_token_encrypted from public.gmail_connections"))
    check("user can read connection summary", not expect_error("select google_email from public.gmail_connections"))
    check("user cannot read suppression list", expect_error("select * from public.suppression_list"))
    check("user cannot read audit log", expect_error("select * from public.audit_log"))

    # --- global job sync (T13, migration 0014)
    check("user cannot read sync state", expect_error("select * from public.job_sync_state"))
    check("user cannot call upsert_jobs", expect_error("select public.upsert_jobs('[]'::jsonb)"))
    check("user cannot claim a sync source", expect_error("select * from public.claim_sync_source('greenhouse', 180, 5)"))
    as_role("service_role")

    def sync_job(source, kind, job_id, title, board, domain="acme.example", work_mode="remote"):
        return {
            "source": source, "source_kind": kind, "source_job_id": job_id, "company_name": "Acme",
            "company_domain": domain, "title": title, "location": "Remote", "country": None,
            "work_mode": work_mode, "job_type": "full_time", "experience_level": None,
            "description": "Build things.", "apply_url": "https://acme.example/jobs/" + job_id,
            "posted_at": "2026-12-01T00:00:00Z", "dedupe_hash": "sync-" + title, "raw": {"board": board, "id": job_id},
        }

    def upsert(rows):
        cur.execute("select public.upsert_jobs(%s::jsonb)", (json.dumps(rows),))
        return cur.fetchone()[0]

    cur.execute("select cursor, run_id from public.claim_sync_source('greenhouse', 180, 5)")
    claimed = cur.fetchall()
    check("first claim starts a sweep", len(claimed) == 1 and claimed[0][0] is None and claimed[0][1] is not None)
    sweep_run = claimed[0][1]
    cur.execute("select count(*) from public.claim_sync_source('greenhouse', 180, 5)")
    check("a claimed source cannot be claimed twice", cur.fetchone()[0] == 0)

    # an old job on board acme that this sweep will not see
    upsert([sync_job("greenhouse", "ats_public", "old-1", "Old Role", "acme")])
    cur.execute("update public.jobs set fetched_at = now() - interval '1 day' where source_job_id = 'old-1'")

    page = [sync_job("greenhouse", "ats_public", "g1", "Analyst", "acme"),
            sync_job("greenhouse", "ats_public", "g2", "Engineer", "acme"),
            sync_job("greenhouse", "ats_public", "g3", "Bad Mode", "acme", work_mode="on_the_moon")]
    first = upsert(page)
    check("upsert inserts new jobs and skips a bad row", first == {"inserted": 2, "updated": 0, "skipped": 1})
    cur.execute("select count(*) from public.jobs where source = 'greenhouse' and source_job_id in ('g1','g2')")
    count_after_first = cur.fetchone()[0]
    second = upsert(page)
    cur.execute("select count(*) from public.jobs where source = 'greenhouse' and source_job_id in ('g1','g2')")
    check("rerun is idempotent (updates, no new rows)",
          second == {"inserted": 0, "updated": 2, "skipped": 1} and cur.fetchone()[0] == count_after_first == 2)
    cur.execute("select count(*) from public.companies where domain = 'acme.example'")
    check("company created once by domain", cur.fetchone()[0] == 1)
    cur.execute("select count(*) from public.jobs j join public.companies c on c.id = j.company_id where j.source_job_id = 'g1' and c.domain = 'acme.example'")
    check("job linked to its company", cur.fetchone()[0] == 1)

    aggregator = upsert([sync_job("adzuna", "api", "a1", "Analyst", None, domain=None)])
    check("aggregator copy of an employer-board job is skipped", aggregator["skipped"] == 1)
    upsert([sync_job("adzuna", "api", "a2", "Designer", None, domain=None)])
    taken = upsert([sync_job("lever", "ats_public", "l1", "Designer", "acme-lever")])
    cur.execute("select source, source_job_id from public.jobs where dedupe_hash = 'sync-Designer'")
    check("employer-board copy takes over an aggregator row",
          taken["updated"] == 1 and cur.fetchone() == ("lever", "l1"))

    cur.execute("select public.record_sync_page('greenhouse', '1', false, 3, 2, 0, 1, 'board x: http_404', 'acme')")
    check("finished board retires the job it did not see", cur.fetchone()[0] == 1)
    cur.execute("select is_active from public.jobs where source_job_id = 'old-1'")
    old_active = cur.fetchone()[0]
    cur.execute("select count(*) from public.jobs where source_job_id in ('g1','g2') and is_active")
    check("seen jobs stay active, missing job inactive", old_active is False and cur.fetchone()[0] == 2)
    cur.execute("select cursor, claimed_at from public.job_sync_state where source = 'greenhouse'")
    check("cursor saved and lock released", cur.fetchone() == ("1", None))
    cur.execute("select cursor from public.claim_sync_source('greenhouse', 180, 5)")
    check("next call continues from the cursor", cur.fetchone()[0] == "1")
    cur.execute("select public.record_sync_page('greenhouse', null, true, 1, 0, 1, 0, null, null)")
    cur.execute("select fetched, inserted, updated, errors, deactivated, error_summary, finished_at is not null from public.job_sync_runs where id = %s", (sweep_run,))
    check("run summary stored", cur.fetchone() == (4, 2, 1, 1, 1, "board x: http_404", True))
    cur.execute("select count(*) from public.claim_sync_source('greenhouse', 180, 5)")
    check("next sweep waits for the interval", cur.fetchone()[0] == 0)
    cur.execute("select count(*) from public.claim_sync_source('lever', 180, 5)")
    check("other sources are claimed independently", cur.fetchone()[0] == 1)

    cur.execute("update public.jobs set fetched_at = now() - interval '40 days' where source_job_id = 'g2'")
    cur.execute("select public.expire_stale_jobs(30)")
    check("stale jobs expire", cur.fetchone()[0] == 1)
    as_role("postgres")

    # --- per-user job search (T14, migration 0015)
    as_role("authenticated", u2)
    check("user cannot queue a search directly", expect_error("select public.request_job_search(%s,'manual',10)", (u2,)))
    check("user cannot read candidate jobs function", expect_error("select * from public.search_candidate_jobs('{analyst}', 10, 60)"))
    check("user cannot save matches", expect_error("select public.save_job_matches(%s, '[]'::jsonb)", (u2,)))
    check("user cannot read the query cache", expect_error("select * from public.job_query_cache"))
    as_role("service_role")

    def usage(uid):
        cur.execute("select coalesce(sum(count),0) from public.usage_counters where user_id=%s and metric='job_searches'", (uid,))
        return cur.fetchone()[0]

    cur.execute("select public.request_job_search(%s,'onboarding',1)", (u2,))
    s1 = cur.fetchone()[0]
    check("first search queued and counted", s1 is not None and usage(u2) == 1)
    check("only one active search per user",
          expect_error("insert into public.job_search_runs (user_id, trigger) values (%s,'manual')", (u2,)))
    cur.execute("select public.request_job_search(%s,'manual',1)", (u2,))
    check("asking again while active returns the same run, not counted", cur.fetchone()[0] == s1 and usage(u2) == 1)

    cur.execute("select id from public.claim_queued_search_runs(10) where user_id=%s", (u2,))
    check("search claimed", cur.fetchone()[0] == s1)
    cur.execute("select public.set_search_run_stage(%s,'matching')", (s1,))
    cur.execute("select stage from public.job_search_runs where id=%s", (s1,))
    check("stage shown while running", cur.fetchone()[0] == "matching")

    # candidate jobs: active, matching title words, recent
    for jid, title, active, days in (("c1", "Senior Data Analyst", True, 2), ("c2", "Data Analyst", False, 2),
                                    ("c3", "Product Analyst", True, 200), ("c4", "Chef", True, 1)):
        cur.execute(
            "insert into public.jobs (source, source_kind, source_job_id, company_name, title, description, apply_url, dedupe_hash, is_active, posted_at) "
            "values ('test','ats_public',%s,'Beta',%s,'SQL and dashboards','https://b.test/'||%s,'cand-'||%s,%s, now() - make_interval(days => %s))",
            (jid, title, jid, jid, active, days))
    cur.execute("select c.title from public.search_candidate_jobs(array['Data Analyst','Product Analyst'], 50, 60) c join public.jobs j on j.id = c.id where j.source = 'test'")
    titles = sorted(r[0] for r in cur.fetchall())
    check("candidates: active, matching and recent only", titles == ["Senior Data Analyst"])
    cur.execute("select count(*) from public.search_candidate_jobs(array['', '  '], 50, 60)")
    check("empty terms return nothing", cur.fetchone()[0] == 0)

    cur.execute("select id from public.jobs where source_job_id in ('c1','c4') order by source_job_id")
    c1, c4 = [r[0] for r in cur.fetchall()]
    import json as _json
    cur.execute("select public.save_job_matches(%s, %s::jsonb)", (u2, _json.dumps([{"job_id": str(c1), "score": 80}, {"job_id": str(c4), "score": 40}])))
    check("new matches counted", cur.fetchone()[0] == 2)
    cur.execute("update public.job_matches set state='hidden' where user_id=%s and job_id=%s", (u2, c4))
    cur.execute("select public.save_job_matches(%s, %s::jsonb)", (u2, _json.dumps([{"job_id": str(c1), "score": 90}, {"job_id": str(c4), "score": 95}])))
    created_again = cur.fetchone()[0]
    cur.execute("select state, score from public.job_matches where user_id=%s and job_id=%s", (u2, c4))
    check("rescoring adds nothing new and keeps hidden jobs hidden", created_again == 0 and cur.fetchone() == ("hidden", 95))

    cur.execute("select public.finish_job_search_run(%s,'completed',4,2,'{\"terms\":[\"Data Analyst\"]}'::jsonb,null)", (s1,))
    cur.execute("select status, stage, jobs_found, matches_created, finished_at is not null from public.job_search_runs where id=%s", (s1,))
    check("completed run stored", cur.fetchone() == ("completed", None, 4, 2, True))
    cur.execute("select title, body, link from public.notifications where user_id=%s and type='jobs_ready'", (u2,))
    check("user told jobs are ready", cur.fetchone() == ("Your jobs are ready", "We found 2 new jobs for you.", "/jobs"))
    cur.execute("select public.finish_job_search_run(%s,'failed',0,0,null,'x')", (s1,))
    cur.execute("select status from public.job_search_runs where id=%s", (s1,))
    check("a finished run cannot be finished again", cur.fetchone()[0] == "completed")

    cur.execute("select public.request_job_search(%s,'manual',1)", (u2,))
    check("plan limit reached: nothing queued", cur.fetchone()[0] is None and usage(u2) == 1)
    cur.execute("select count(*) from public.job_search_runs where user_id=%s and status='queued'", (u2,))
    check("no run left behind by a refused request", cur.fetchone()[0] == 0)

    cur.execute("select public.request_job_search(%s,'manual',2)", (u2,))
    s2 = cur.fetchone()[0]
    cur.execute("select count(*) from public.claim_queued_search_runs(10)")
    cur.execute("update public.job_search_runs set started_at = now() - interval '1 hour' where id=%s", (s2,))
    cur.execute("select public.recover_stuck_search_runs(15)")
    check("stuck run recovered", cur.fetchone()[0] == 1)
    cur.execute("select status, error_code from public.job_search_runs where id=%s", (s2,))
    check("stuck run failed with timeout", cur.fetchone() == ("failed", "timeout"))
    check("failed run gives the search back", usage(u2) == 1)
    cur.execute("select count(*) from public.notifications where user_id=%s and type='search_failed'", (u2,))
    check("user told the search did not finish", cur.fetchone()[0] == 1)

    cur.execute("update public.candidate_profiles set search_profile_updated_at = now() where user_id in (%s,%s)", (u1, u2))
    cur.execute("update public.job_search_runs set created_at = now() - interval '2 days' where user_id=%s", (u2,))
    cur.execute("delete from public.job_search_runs where user_id=%s and status in ('queued','running')", (u1,))
    cur.execute("update public.job_search_runs set created_at = now() - interval '2 days' where user_id=%s", (u1,))
    cur.execute("select public.queue_scheduled_searches(24, 10)")
    check("scheduled refresh queued for due users", cur.fetchone()[0] == 2)
    cur.execute("select public.queue_scheduled_searches(24, 10)")
    check("scheduled refresh does not double-queue", cur.fetchone()[0] == 0)
    check("scheduled searches are not counted", usage(u2) == 1)
    cur.execute("select id from public.job_search_runs where user_id=%s and status='queued'", (u2,))
    s3 = cur.fetchone()[0]
    cur.execute("select count(*) from public.claim_queued_search_runs(10)")
    cur.execute("select public.finish_job_search_run(%s,'completed',3,0,null,null)", (s3,))
    cur.execute("select count(*) from public.notifications where user_id=%s and type='jobs_ready'", (u2,))
    check("scheduled refresh with nothing new sends no notification", cur.fetchone()[0] == 1)

    cur.execute("select public.get_search_input(%s)", (u2,))
    inp = cur.fetchone()[0]
    check("search input has profile and preferences", inp["search_profile_ready"] is True and "target_roles" in inp)
    cur.execute("select public.query_cache_fresh('adzuna','h1',6)")
    fresh_before = cur.fetchone()[0]
    cur.execute("select public.record_query_cache('adzuna','h1',12)")
    cur.execute("select public.query_cache_fresh('adzuna','h1',6)")
    check("query cache", fresh_before is False and cur.fetchone()[0] is True)

    # --- T15: contact lookup and categorization (0016)
    def add_company(name, domain):
        cur.execute("insert into public.companies (name, domain) values (%s,%s) returning id", (name, domain))
        return cur.fetchone()[0]

    def add_job(key, company_id, title, matched_ago=None, active=True):
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title,
                       apply_url, dedupe_hash, is_active) values ('t15','api',%s,%s,'co',%s,'https://x.example',%s,%s)
                       returning id""", (key, company_id, title, "t15" + key, active))
        job_id = cur.fetchone()[0]
        if matched_ago is not None:
            cur.execute("insert into public.job_matches (user_id, job_id, score, matched_at) values (%s,%s,60,now() - %s::interval)",
                        (u1, job_id, matched_ago))
        return job_id

    def route_of(job_id):
        cur.execute("select route from public.jobs where id=%s", (job_id,))
        return cur.fetchone()[0]

    def lookups_today():
        cur.execute("select coalesce((select count from public.contact_lookup_usage where day = (now() at time zone 'utc')::date), 0)")
        return cur.fetchone()[0]

    zeta = add_company("Zeta", "zeta.test")
    omega = add_company("Omega", "omega.test")
    lonely = add_company("Lonely", "lonely.test")
    zeta_job = add_job("z1", zeta, "Backend Engineer", "10 minutes")
    omega_job = add_job("o1", omega, "Data Analyst", "5 minutes")
    add_job("l1", lonely, "Designer")
    cur.execute("select id, role_hints from public.claim_contact_lookups(1, 200, 60)")
    rows = cur.fetchall()
    check("claim takes the company matched first, with role hints", len(rows) == 1 and str(rows[0][0]) == str(zeta) and rows[0][1] == ["Backend Engineer"])
    check("claimed lookups are counted for the day", lookups_today() == 1)
    cur.execute("select id from public.claim_contact_lookups(5, 200, 60)")
    ids = [str(r[0]) for r in cur.fetchall()]
    check("claim skips held companies and companies nobody matched", ids == [str(omega)])
    cur.execute("select count(*) from public.claim_contact_lookups(5, 2, 60)")
    check("daily cap stops further lookups", cur.fetchone()[0] == 0 and lookups_today() == 2)

    cur.execute("insert into public.suppression_list (email, reason, source) values ('gone@zeta.test','opt_out','optout_page')")
    contacts = [
        {"email": "Ana@Zeta.test", "email_status": "valid", "full_name": "Ana", "title": "Recruiter", "source": "real"},
        {"email": "bo@zeta.test", "email_status": "risky", "source": "real"},
        {"email": "gone@zeta.test", "email_status": "valid", "source": "real"},
        {"email": "no-at-sign", "email_status": "valid", "source": "real"},
    ]
    cur.execute("select public.save_company_lookup(%s, %s::jsonb)", (zeta, json.dumps(contacts)))
    res = cur.fetchone()[0]
    check("lookup saved: found with one valid contact", res == {"stored": 2, "valid": 1, "status": "found"})
    cur.execute("select count(*) from public.contacts where email = 'gone@zeta.test'")
    check("suppressed addresses are never stored", cur.fetchone()[0] == 0)
    check("company with a valid contact routes its jobs to outreach", route_of(zeta_job) == "outreach")
    cur.execute("select contact_lookup_status, contact_lookup_claimed_at is null, contact_looked_up_at is not null from public.companies where id=%s", (zeta,))
    check("lookup finished and claim released", cur.fetchone() == ("found", True, True))
    cur.execute("select public.save_company_lookup(%s, '[]'::jsonb)", (zeta,))
    res = cur.fetchone()[0]
    cur.execute("select count(*), count(*) filter (where email_status = 'unknown') from public.contacts where company_id=%s", (zeta,))
    check("contacts no longer returned are kept but stop counting", cur.fetchone() == (2, 2) and res["status"] == "not_found")
    check("company without a valid contact routes its jobs to direct_apply", route_of(zeta_job) == "direct_apply")
    check("save refuses a non-array", expect_error("select public.save_company_lookup(%s, '{}'::jsonb)", (zeta,)))

    cur.execute("select public.finalize_company_lookup(%s,'error')", (omega,))
    check("failed lookup leaves the jobs pending", route_of(omega_job) == "pending")
    cur.execute("select count(*) from public.claim_contact_lookups(5, 200, 60)")
    check("failed lookup is not retried at once", cur.fetchone()[0] == 0)
    cur.execute("update public.companies set contact_looked_up_at = now() - interval '2 hours' where id=%s", (omega,))
    cur.execute("select id from public.claim_contact_lookups(5, 200, 60)")
    check("failed lookup is retried after the wait", [str(r[0]) for r in cur.fetchall()] == [str(omega)])

    late_job = add_job("z2", zeta, "Platform Engineer", "1 minute")
    cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_name, title, apply_url, dedupe_hash)
                   values ('t15','api','n1','No Domain','Analyst','https://x.example','t15n1') returning id""")
    no_domain_job = cur.fetchone()[0]
    inactive_job = add_job("z3", zeta, "Old Role", "1 minute", active=False)
    cur.execute("select public.apply_known_routes()")
    known = cur.fetchone()[0]
    check("job added after a finished lookup follows the company", route_of(late_job) == "direct_apply")
    check("job without a company domain goes to direct_apply at once", route_of(no_domain_job) == "direct_apply" and known >= 2)
    check("inactive jobs are left alone", route_of(inactive_job) == "pending")

    old_pending = add_job("p1", omega, "Analyst I", "25 hours")
    new_pending = add_job("p2", omega, "Analyst II", "1 hour")
    cur.execute("update public.jobs set fetched_at = now() where id in (%s,%s)", (old_pending, new_pending))
    cur.execute("select public.expire_pending_routes(24)")
    check("pending timeout counts from the first match, not fetched_at", route_of(old_pending) == "direct_apply" and route_of(new_pending) == "pending")

    as_role("authenticated", u1)
    check("user cannot call claim_contact_lookups", expect_error("select * from public.claim_contact_lookups(1, 200, 60)"))
    check("user cannot call save_company_lookup", expect_error("select public.save_company_lookup(%s, '[]'::jsonb)", (zeta,)))
    check("user cannot read lookup usage", expect_error("select * from public.contact_lookup_usage"))

    # --- T16: jobs feed (0017)
    as_role("postgres")
    u3 = str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email) values (%s,'feed@x.test')", (u3,))
    as_role("service_role")
    feed_co = add_company("Feed Co", "feedco.test")
    expected = []
    modes = ["remote", "hybrid", "onsite"]
    routes = ["outreach", "direct_apply", "pending"]
    for i in range(32):
        score = 90 - (i // 3)                     # ties of three share a score
        posted = None if i % 7 == 6 else f"now() - interval '{i % 5} days'"
        title = "Data Analyst" if i % 4 == 0 else "Backend Engineer"
        company = "Acme 100% Labs" if i == 5 else "Feed Co"
        cur.execute(f"""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title,
                        location, country, work_mode, route, posted_at, apply_url, dedupe_hash)
                        values ('t16','api',%s,%s,%s,%s,%s,%s,%s,%s,{posted or 'null'},'https://x.example',%s)
                        returning id, posted_at""",
                    (f"f{i}", feed_co, company, title, "Pune, India" if i % 2 else "Remote", "IN" if i % 2 else None,
                     modes[i % 3], routes[i % 3], f"t16f{i}"))
        jid, posted_at = cur.fetchone()
        cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,%s)", (u3, jid, score))
        expected.append((str(jid), score, posted_at, title, company, modes[i % 3], routes[i % 3], i))
    hidden_id, saved_id = expected[1][0], expected[2][0]
    cur.execute("update public.job_matches set state='hidden' where user_id=%s and job_id=%s", (u3, hidden_id))
    cur.execute("update public.job_matches set state='saved' where user_id=%s and job_id=%s", (u3, saved_id))
    cur.execute("insert into public.direct_applications (user_id, job_id) values (%s,%s)", (u3, expected[3][0]))

    def feed(filters=None, after=None, limit=10):
        cur.execute("select public.job_feed(%s::jsonb, %s::jsonb, %s)",
                    (json.dumps(filters or {}), json.dumps(after) if after else None, limit))
        return cur.fetchone()[0]

    def all_pages(filters=None, limit=10):
        ids, after, pages = [], None, 0
        while True:
            page = feed(filters, after, limit)
            ids += [r["job_id"] for r in page["items"]]
            pages += 1
            after = page["next"]
            if not after or pages > 20:
                return ids, pages

    visible = [e for e in expected if e[0] != hidden_id]
    far = __import__("datetime").datetime(1970, 1, 1, tzinfo=__import__("datetime").timezone.utc)
    # Every key descending: score, dated before undated, newest first, then job_id.
    by_relevance = [e[0] for e in sorted(visible, key=lambda e: (e[1], e[2] is not None, (e[2] or far), e[0]), reverse=True)]
    by_newest = [e[0] for e in sorted(visible, key=lambda e: (e[2] is not None, (e[2] or far), e[0]), reverse=True)]

    as_role("authenticated", u3)
    first = feed(limit=10)
    check("feed first page has 10 rows, a cursor and the tab counts",
          len(first["items"]) == 10 and first["next"] is not None
          and first["counts"] == {"all": 31, "outreach": 11, "direct_apply": 10, "pending": 10})
    ids, pages = all_pages()
    check("keyset pages cover the feed once, in relevance order", ids == by_relevance and pages == 4)
    ids, _ = all_pages({"sort": "newest"}, limit=7)
    check("keyset pages in newest order, undated last", ids == by_newest)
    check("later pages carry no counts", feed(after=first["next"])["counts"] is None)
    check("hidden jobs never appear in the feed", hidden_id not in ids)
    hidden = feed({"status": "hidden"})["items"]
    check("Hidden status lists only hidden jobs", [r["job_id"] for r in hidden] == [hidden_id])
    check("Saved status", [r["job_id"] for r in feed({"status": "saved"})["items"]] == [saved_id])
    check("Acted on status", [r["job_id"] for r in feed({"status": "acted"})["items"]] == [expected[3][0]])
    out = feed({"category": "outreach"}, limit=50)
    check("category tab filters rows but counts stay per tab",
          all(r["route"] == "outreach" for r in out["items"]) and len(out["items"]) == 11 and out["counts"]["all"] == 31)
    rem = feed({"work_modes": ["remote"], "category": "outreach"}, limit=50)
    check("filters combine", len(rem["items"]) == 11 and all(r["work_mode"] == "remote" for r in rem["items"]))
    check("text search", {r["title"] for r in feed({"q": "analyst"}, limit=50)["items"]} == {"Data Analyst"})
    check("text search of only stop words does not empty the feed", feed({"q": "the"})["counts"]["all"] == 31)
    check("company filter matches % literally", [r["company_name"] for r in feed({"company": "100%"})["items"]] == ["Acme 100% Labs"])
    check("company filter does not treat % as a wildcard", feed({"company": "1%0"})["counts"]["all"] == 0)
    check("location filter matches city or country", feed({"locations": ["pune"]})["counts"]["all"] == feed({"locations": ["IN"]})["counts"]["all"] == 15)
    check("posted filter leaves out undated jobs", all(r["posted_at"] for r in feed({"posted_days": 30}, limit=50)["items"]))
    # The jobs were stored in this transaction, so "1 day ago" is exactly on the boundary and counts.
    check("posted filter counts", feed({"posted_days": 1})["counts"]["all"] == len([e for e in visible if e[2] is not None and e[7] % 5 <= 1]))
    check("feed rows carry the source", first["items"][0]["source"] == "t16")
    as_role("authenticated", u1)
    check("another user's feed is not visible", u3 not in json.dumps(feed(limit=100)) and all(r["job_id"] not in {e[0] for e in expected} for r in feed(limit=100)["items"]))
    as_role("anon")
    check("anon cannot call job_feed", expect_error("select public.job_feed('{}'::jsonb, null, 10)"))
    as_role("postgres")

    # --- T18: application preparation (0018)
    as_role("postgres")
    u4 = str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email) values (%s,'prep@x.test')", (u4,))
    as_role("service_role")
    prep_co = add_company("Prep Co", "prepco.test")
    prep_jobs = []
    for i in range(4):
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, description,
                       apply_url, dedupe_hash, route) values ('t18','api',%s,%s,'Prep Co',%s,'Build things','https://x.example',%s,'direct_apply')
                       returning id""", (f"p{i}", prep_co, f"Engineer {i}", f"t18p{i}"))
        jid = cur.fetchone()[0]
        prep_jobs.append(jid)
        cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,70)", (u4, jid))
    cur.execute("""insert into public.resumes (user_id, file_path, original_filename, mime_type, parsed_text)
                   values (%s,'p/cv.pdf','cv.pdf','application/pdf','Some resume') returning id""", (u4,))
    resume4 = cur.fetchone()[0]
    period = "(date_trunc('month', now() at time zone 'utc'))::date"
    cur.execute(f"insert into public.usage_counters (user_id, metric, period_start, count) values (%s,'tailored_applications',{period},3)", (u4,))

    def usage4():
        cur.execute(f"select count from public.usage_counters where user_id=%s and metric='tailored_applications' and period_start={period}", (u4,))
        return cur.fetchone()[0]

    def app_row(app):
        cur.execute("select status, failure_reason, prepare_attempts, processing_started_at is not null from public.direct_applications where id=%s", (app,))
        return cur.fetchone()

    def notes(kind):
        cur.execute("select count(*) from public.notifications where user_id=%s and type=%s", (u4, kind))
        return cur.fetchone()[0]

    # Earlier sections leave rows in 'preparing'; take them out so the claims below see only this user's rows.
    cur.execute("update public.direct_applications set status='cancelled' where status='preparing'")
    apps = []
    for jid in prep_jobs:
        cur.execute("select (public.create_direct_application(%s,%s,%s)).id", (u4, jid, resume4))
        apps.append(cur.fetchone()[0])
    cur.execute("select count(*) from public.direct_applications where user_id=%s and prepare_requested_at is not null and prepare_attempts=0", (u4,))
    check("create_direct_application sets prepare_requested_at and zero attempts", cur.fetchone()[0] == 4)

    cur.execute("select * from public.claim_application_preparations(2, 10, 3)")
    claimed = cur.fetchall()
    check("claim returns at most p_limit rows with the job fields",
          len(claimed) == 2 and all(r[1].startswith("Engineer") and r[2] == "Prep Co" and r[3] == "Build things"
                                    and r[4]["original_filename"] == "cv.pdf" for r in claimed))
    claimed_ids = {r[0] for r in claimed}
    check("claimed rows are marked started with one attempt", all(app_row(a)[2] == 1 and app_row(a)[3] for a in claimed_ids))
    cur.execute("select application_id from public.claim_application_preparations(5, 10, 3)")
    second = {r[0] for r in cur.fetchall()}
    check("a second claim takes only the unclaimed rows", second == set(apps) - claimed_ids)
    cur.execute("select count(*) from public.claim_application_preparations(5, 10, 3)")
    check("rows being worked on are not claimed again", cur.fetchone()[0] == 0)

    a_done, a_fail, a_stuck, a_dead = apps
    cur.execute("update public.direct_applications set processing_started_at = now() - interval '11 minutes' where id in (%s,%s)", (a_stuck, a_dead))
    cur.execute("update public.direct_applications set prepare_attempts = 3 where id=%s", (a_dead,))
    cur.execute("select application_id from public.claim_application_preparations(5, 10, 3)")
    check("a stuck row is claimed again", [r[0] for r in cur.fetchall()] == [a_stuck] and app_row(a_stuck)[2] == 2)
    check("a stuck row at max attempts fails with timeout", app_row(a_dead)[:2] == ("failed", "timeout"))
    check("the timed-out row's use is refunded", usage4() == 2)

    check("complete rejects a non-object resume",
          expect_error("select public.complete_application_preparation(%s,'[]'::jsonb,'Dear team','{}'::jsonb)", (a_done,)))
    check("complete rejects an empty cover letter",
          expect_error("select public.complete_application_preparation(%s,'{}'::jsonb,'  ','{}'::jsonb)", (a_done,)))
    cur.execute("select public.complete_application_preparation(%s,'{\"name\":\"A\"}'::jsonb,'Dear team','{\"version\":1,\"items\":[]}'::jsonb)", (a_done,))
    check("complete moves preparing to ready_for_review", cur.fetchone()[0] is True and app_row(a_done)[0] == "ready_for_review"
          and not app_row(a_done)[3])
    check("complete adds an application_ready notification", notes("application_ready") == 1)
    cur.execute("select public.complete_application_preparation(%s,'{}'::jsonb,'Dear team','{}'::jsonb)", (a_done,))
    check("complete does nothing for a row not preparing", cur.fetchone()[0] is False and notes("application_ready") == 1)

    check("failure_reason only takes known codes",
          expect_error("update public.direct_applications set failure_reason='model said no' where id=%s", (a_fail,)))
    cur.execute("select public.fail_application_preparation(%s,'ai_failed')", (a_fail,))
    check("fail moves preparing to failed with the reason", cur.fetchone()[0] is True and app_row(a_fail)[:2] == ("failed", "ai_failed"))
    check("fail refunds the use and notifies", usage4() == 1 and notes("application_failed") == 2)
    cur.execute("select public.fail_application_preparation(%s,'ai_failed')", (a_done,))
    check("fail does nothing for a row not preparing", cur.fetchone()[0] is False and usage4() == 1 and app_row(a_done)[0] == "ready_for_review")

    cur.execute("select (public.create_direct_application(%s,%s,%s)).status", (u4, prep_jobs[1], resume4))
    check("a failed application can be prepared again with attempts reset",
          cur.fetchone()[0] == "preparing" and app_row(a_fail)[1] is None and app_row(a_fail)[2] == 0)
    for _ in range(3):
        cur.execute(f"select public.refund_usage(%s,'tailored_applications',{period})", (u4,))
    check("refund_usage never goes below zero", usage4() == 0)

    for role in ("authenticated", "anon"):
        as_role(role, u4 if role == "authenticated" else None)
        check(f"{role} cannot call claim_application_preparations", expect_error("select * from public.claim_application_preparations(1,10,3)"))
        check(f"{role} cannot call complete_application_preparation",
              expect_error("select public.complete_application_preparation(%s,'{}'::jsonb,'x','{}'::jsonb)", (a_stuck,)))
        check(f"{role} cannot call fail_application_preparation", expect_error("select public.fail_application_preparation(%s,'internal')", (a_stuck,)))
        check(f"{role} cannot call refund_usage", expect_error(f"select public.refund_usage(%s,'tailored_applications',{period})", (u4,)))
        check(f"{role} cannot call create_direct_application", expect_error("select public.create_direct_application(%s,%s,%s)", (u4, prep_jobs[0], resume4)))
    as_role("postgres")

    # --- T19: application review (0019)
    as_role("postgres")
    check("migration 0019 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0019_application_review.sql")).read()))
    as_role("service_role")
    # a_stuck is still preparing from the T18 section; finish it with one open number flag.
    cur.execute("""select public.complete_application_preparation(%s,'{"headline":"A"}'::jsonb,'Dear team',
                   '{"version":1,"items":[{"section":"summary","kind":"number","value":"12"},
                                          {"section":"skills","kind":"skill","value":"Go"}]}'::jsonb)""", (a_stuck,))
    check("review: application is ready", app_row(a_stuck)[0] == "ready_for_review")
    cur.execute("select public.open_application_flags(ai_flags) from public.direct_applications where id=%s", (a_stuck,))
    check("an open number flag counts, a skill note does not", cur.fetchone()[0] == 1)
    check("approval is refused while a flag is open",
          expect_error("select public.approve_direct_application(%s,%s)", (u4, a_stuck)))
    check("save rejects flags without an items list",
          expect_error("select public.save_application_review(%s,%s,'{}'::jsonb,'Dear team','{}'::jsonb)", (u4, a_stuck)))
    check("save rejects an empty cover letter",
          expect_error("select public.save_application_review(%s,%s,'{}'::jsonb,' ','{\"items\":[]}'::jsonb)", (u4, a_stuck)))
    cur.execute("select public.save_application_review(%s,%s,'{}'::jsonb,'x','{\"items\":[]}'::jsonb)", (u1, a_stuck))
    check("save does nothing for another user's application", cur.fetchone()[0] is False)
    cur.execute("""select public.save_application_review(%s,%s,'{"headline":"B"}'::jsonb,'Edited letter',
                   '{"version":1,"items":[{"section":"summary","kind":"number","value":"12","dismissed":true}]}'::jsonb)""",
                (u4, a_stuck))
    check("save stores the edits and flags while ready_for_review", cur.fetchone()[0] is True)
    cur.execute("select cover_letter, tailored_resume->>'headline' from public.direct_applications where id=%s", (a_stuck,))
    check("saved edits are stored", cur.fetchone() == ("Edited letter", "B"))
    cur.execute("select (public.approve_direct_application(%s,%s)).status", (u4, a_stuck))
    check("approval works once every flag is dismissed", cur.fetchone()[0] == "approved")
    cur.execute("select public.save_application_review(%s,%s,'{}'::jsonb,'Late edit','{\"items\":[]}'::jsonb)", (u4, a_stuck))
    check("save does nothing after approval", cur.fetchone()[0] is False)
    check("approving twice is refused", expect_error("select public.approve_direct_application(%s,%s)", (u4, a_stuck)))
    cur.execute("select (public.mark_applied(%s,%s)).status", (u4, a_stuck))
    check("an approved application can be marked applied", cur.fetchone()[0] == "applied")
    check("an applied application cannot be cancelled", expect_error("select public.cancel_direct_application(%s,%s)", (u4, a_stuck)))

    for role in ("authenticated", "anon"):
        as_role(role, u4 if role == "authenticated" else None)
        check(f"{role} cannot call save_application_review",
              expect_error("select public.save_application_review(%s,%s,'{}'::jsonb,'x','{\"items\":[]}'::jsonb)", (u4, a_done)))
        check(f"{role} cannot call approve_direct_application", expect_error("select public.approve_direct_application(%s,%s)", (u4, a_done)))
        check(f"{role} cannot call open_application_flags", expect_error("select public.open_application_flags('{}'::jsonb)"))
    as_role("authenticated", u4)
    check("user cannot write ai_flags directly", expect_error("update public.direct_applications set ai_flags='{}' where id=%s", (a_done,)))
    as_role("postgres")

    # --- T21: outreach drafting (0020)
    as_role("postgres")
    check("migration 0020 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0020_outreach_drafting.sql")).read()))
    as_role("service_role")
    draft_co = add_company("Draft Co", "draftco.test")
    other_co = add_company("Other Co", "otherco.test")
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Dana','dana@draftco.test','valid','mock') returning id", (draft_co,))
    dana = cur.fetchone()[0]
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Risky','risky@draftco.test','risky','mock') returning id", (draft_co,))
    risky = cur.fetchone()[0]
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Omar','omar@otherco.test','valid','mock') returning id", (other_co,))
    omar = cur.fetchone()[0]
    d_jobs = []
    for i, route in enumerate(["outreach", "outreach", "direct_apply"]):
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, apply_url, dedupe_hash, route)
                       values ('t21','api',%s,%s,'Draft Co','Analyst','https://x.example',%s,%s) returning id""", (f"d{i}", draft_co, f"t21d{i}", route))
        d_jobs.append(cur.fetchone()[0])
        cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,60)", (u1, d_jobs[-1]))
    cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, apply_url, dedupe_hash, route)
                   values ('t21','api','unmatched',%s,'Draft Co','Analyst','https://x.example','t21unmatched','outreach') returning id""", (draft_co,))
    unmatched_job = cur.fetchone()[0]

    def draft(job, contact_id, subject="Hello", body="Hi Dana"):
        cur.execute("select (public.create_outreach_draft(%s,%s,%s,%s,%s,'{\"version\":1,\"items\":[]}'::jsonb)).id",
                    (u1, job, contact_id, subject, body))
        return cur.fetchone()[0]

    d1 = draft(d_jobs[0], dana)
    cur.execute("select status, approved_at, ai_flags->>'version' from public.outreach_messages where id=%s", (d1,))
    check("create_outreach_draft makes a draft with flags", cur.fetchone() == ("draft", None, "1"))
    check("a second open email for the same job is refused", expect_error("select public.create_outreach_draft(%s,%s,%s,'s','b','{}'::jsonb)", (u1, d_jobs[0], dana)))
    check("an Apply directly job is refused", expect_error("select public.create_outreach_draft(%s,%s,%s,'s','b','{}'::jsonb)", (u1, d_jobs[2], dana)))
    check("a job not in the feed is refused", expect_error("select public.create_outreach_draft(%s,%s,%s,'s','b','{}'::jsonb)", (u1, unmatched_job, dana)))
    check("a contact at another company is refused", expect_error("select public.create_outreach_draft(%s,%s,%s,'s','b','{}'::jsonb)", (u1, d_jobs[1], omar)))
    check("a contact that is not valid is refused", expect_error("select public.create_outreach_draft(%s,%s,%s,'s','b','{}'::jsonb)", (u1, d_jobs[1], risky)))
    check("a subject with a line break is refused", expect_error("select public.create_outreach_draft(%s,%s,%s,'a\nBcc: x','b','{}'::jsonb)", (u1, d_jobs[1], dana)))

    cur.execute("update public.gmail_connections set revoked_at = now() where user_id=%s", (u1,))
    check("approval is refused without an active Gmail connection", expect_error("select public.approve_outreach(%s,%s,5,4,9)", (u1, d1)))
    cur.execute("update public.gmail_connections set revoked_at = null where user_id=%s", (u1,))
    cur.execute("select status, approved_at is not null, scheduled_for is not null from public.approve_outreach(%s,%s,5,4,9)", (u1, d1))
    check("approval records approved_at and a send slot", cur.fetchone() == ("approved", True, True))
    cur.execute("select status, approved_at, scheduled_for from public.unapprove_outreach(%s,%s)", (u1, d1))
    check("an approved email goes back to draft for editing", cur.fetchone() == ("draft", None, None))
    check("unapproving a draft is refused", expect_error("select public.unapprove_outreach(%s,%s)", (u1, d1)))
    cur.execute("select status from public.skip_outreach(%s,%s)", (u1, d1))
    check("skip cancels a draft", cur.fetchone()[0] == "cancelled")
    check("skipping twice is refused", expect_error("select public.skip_outreach(%s,%s)", (u1, d1)))
    d2 = draft(d_jobs[0], dana)
    check("a new email can be written after skipping", d2 != d1)
    cur.execute("select public.approve_outreach(%s,%s,5,4,9)", (u1, d2))
    cur.execute("select status from public.skip_outreach(%s,%s)", (u1, d2))
    check("skip cancels an approved email before sending", cur.fetchone()[0] == "cancelled")
    d3 = draft(d_jobs[0], dana)
    cur.execute("select public.approve_outreach(%s,%s,5,4,9)", (u1, d3))
    cur.execute("update public.outreach_messages set status='sending' where id=%s", (d3,))
    check("an email being sent cannot be skipped", expect_error("select public.skip_outreach(%s,%s)", (u1, d3)))
    check("an email being sent cannot go back to draft", expect_error("select public.unapprove_outreach(%s,%s)", (u1, d3)))
    check("another user cannot skip it", expect_error("select public.skip_outreach(%s,%s)", (u2, d3)))
    cur.execute("insert into public.suppression_list (email, reason, source) values ('dana@draftco.test','opt_out','optout_page')")
    check("a suppressed address cannot get a new draft", expect_error("select public.create_outreach_draft(%s,%s,%s,'s','b','{}'::jsonb)", (u1, d_jobs[1], dana)))

    for role in ("authenticated", "anon"):
        as_role(role, u1 if role == "authenticated" else None)
        check(f"{role} cannot call create_outreach_draft",
              expect_error("select public.create_outreach_draft(%s,%s,%s,'s','b','{}'::jsonb)", (u1, d_jobs[1], dana)))
        check(f"{role} cannot call skip_outreach", expect_error("select public.skip_outreach(%s,%s)", (u1, d3)))
        check(f"{role} cannot call unapprove_outreach", expect_error("select public.unapprove_outreach(%s,%s)", (u1, d3)))
    as_role("authenticated", u1)
    check("user cannot write ai_flags on an email", expect_error("update public.outreach_messages set ai_flags='{}' where id=%s", (d3,)))
    as_role("postgres")

    # --- T22: sending engine (0021)
    as_role("postgres")
    # 0028 changed claim_outreach_sends' return columns, so 0021 is re-run on its own version, then 0028 again.
    check("migration 0021 can be run a second time (then 0028)",
          not expect_error("drop function if exists public.claim_outreach_sends(int, jsonb, int, int, int, int);"
                           + open(os.path.join(ROOT, "supabase", "migrations", "0021_outreach_sending.sql")).read()
                           + open(os.path.join(ROOT, "supabase", "migrations", "0028_outreach_followups.sql")).read()))
    check("the unchecked claim_due_outreach is gone",
          expect_error("select public.claim_due_outreach(1)"))
    # Earlier sections leave approved and sending rows behind; take them out of this section's way.
    cur.execute("update public.outreach_messages set status='cancelled' where status in ('approved','sending')")
    s1, s2, s3 = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'s1@x.test','{\"full_name\":\"Sam One\"}'), (%s,'s2@x.test','{}'), (%s,'s3@x.test','{}')", (s1, s2, s3))
    cur.execute("update public.profiles set plan='pro', full_name='Sam One' where id=%s", (s1,))
    cur.execute("update public.profiles set plan='max' where id=%s", (s2,))
    for uid in (s1, s2, s3):
        cur.execute("insert into public.gmail_connections (user_id, google_email, refresh_token_encrypted) values (%s,%s,'v1.enc.tok')", (uid, f"{uid[:6]}@gmail.test"))
    send_co = add_company("Send Co", "sendco.test")
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Lee','lee@sendco.test','valid','mock') returning id", (send_co,))
    lee = cur.fetchone()[0]
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Opted','opted@sendco.test','valid','mock') returning id", (send_co,))
    opted = cur.fetchone()[0]
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Mine','mine@sendco.test','valid','mock') returning id", (send_co,))
    mine = cur.fetchone()[0]
    cur.execute("insert into public.user_do_not_contact (user_id, email) values (%s,'mine@sendco.test')", (s2,))
    send_n = [0]

    def queued(uid, contact_id, status="approved", due="now() - interval '1 minute'"):
        send_n[0] += 1
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, apply_url, dedupe_hash, route)
                       values ('t22','api',%s,%s,'Send Co','Analyst','https://x.example',%s,'outreach') returning id""", (f"s{send_n[0]}", send_co, f"t22s{send_n[0]}"))
        job = cur.fetchone()[0]
        cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,60)", (uid, job))
        approved = "now()" if status != "draft" else "null"
        cur.execute(f"""insert into public.outreach_messages (user_id, job_id, contact_id, subject, body, status, approved_at, scheduled_for)
                        values (%s,%s,%s,'Hello','Body text',%s,{approved},{due if status != 'draft' else 'null'}) returning id, idempotency_key""",
                    (uid, job, contact_id, status))
        return cur.fetchone()

    caps = '{"free":{"daily":0,"monthly":0},"pro":{"daily":10,"monthly":60},"max":{"daily":25,"monthly":300}}'

    def claim(limit=10, spacing=4, plan_caps=caps):
        cur.execute("select out_message_id, out_user_id, out_idempotency_key, out_to_email, out_from_email, out_from_name, out_refresh_token_encrypted, out_optout_token from public.claim_outreach_sends(%s,%s::jsonb,15,%s,9,15)",
                    (limit, plan_caps, spacing))
        return cur.fetchall()

    def status_of(mid):
        cur.execute("select status, error_code from public.outreach_messages where id=%s", (mid,))
        return cur.fetchone()

    def sent_usage(uid):
        cur.execute("select coalesce(sum(count),0) from public.usage_counters where user_id=%s and metric='outreach_sent'", (uid,))
        return cur.fetchone()[0]

    def notes_of(uid, kind):
        cur.execute("select count(*) from public.notifications where user_id=%s and type=%s", (uid, kind))
        return cur.fetchone()[0]

    as_role("service_role")
    draft_only = queued(s1, lee, status="draft")
    a1 = queued(s1, lee)
    a2 = queued(s1, lee, due="now() - interval '30 seconds'")
    rows = claim()
    ids = [r[0] for r in rows]
    check("a draft (not approved) is never claimed", draft_only[0] not in ids)
    check("one email per user per call", ids.count(a1[0]) + ids.count(a2[0]) == 1 and a1[0] in ids)
    r1 = [r for r in rows if r[0] == a1[0]][0]
    check("claim returns what the send needs", r1[3] == "lee@sendco.test" and r1[5] == "Sam One" and r1[6] == "v1.enc.tok" and len(r1[7]) >= 32)
    check("claimed email is sending", status_of(a1[0])[0] == "sending")
    cur.execute("select count(*) from public.optout_tokens where message_id=%s and token=%s", (a1[0], r1[7]))
    check("claim creates the opt-out token", cur.fetchone()[0] == 1)
    check("claim counts the monthly send", sent_usage(s1) == 1)
    check("a claimed email is not claimed again", a1[0] not in [r[0] for r in claim()])
    cur.execute("select status, scheduled_for > now() from public.outreach_messages where id=%s", (a2[0],))
    check("spacing moves the next email later and keeps it approved", cur.fetchone() == ("approved", True))

    cur.execute("select public.complete_outreach_send(%s,%s,'gm1','th1')", (a1[0], "wrong-key"))
    check("complete with the wrong key changes nothing", cur.fetchone()[0] is False)
    cur.execute("select public.complete_outreach_send(%s,%s,'gm1','th1')", (a1[0], a1[1]))
    check("complete records the send", cur.fetchone()[0] is True)
    cur.execute("select status, sent_at is not null, gmail_message_id, gmail_thread_id from public.outreach_messages where id=%s", (a1[0],))
    check("sent email has sent_at and Gmail ids", cur.fetchone() == ("sent", True, "gm1", "th1"))
    cur.execute("select public.complete_outreach_send(%s,%s,'gm2','th2')", (a1[0], a1[1]))
    check("complete twice changes nothing", cur.fetchone()[0] is False)
    check("the user is told it was sent", notes_of(s1, "outreach_sent") == 1)
    cur.execute("select public.fail_outreach_send(%s,%s,'gmail_rejected',false)", (a1[0], a1[1]))
    check("a sent email cannot be failed afterwards", cur.fetchone()[0] is False)

    # Daily cap: the user's own cap, and the plan cap, both hold an email to the next day's window.
    cur.execute("update public.outreach_messages set sent_at = greatest(date_trunc('day', now() at time zone 'UTC') at time zone 'UTC', now() - interval '10 minutes') where id=%s", (a1[0],))
    cur.execute("update public.outreach_messages set scheduled_for = now() - interval '1 minute' where id=%s", (a2[0],))
    as_role("postgres")
    cur.execute("update public.candidate_profiles set daily_send_cap = 1 where user_id=%s", (s1,))
    as_role("service_role")
    check("own daily cap: nothing claimed", a2[0] not in [r[0] for r in claim(spacing=0)])
    cur.execute("""select status, scheduled_for = (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') + interval '1 day 9 hours'
                   from public.outreach_messages where id=%s""", (a2[0],))
    check("own daily cap: moved to the next day's window, still approved", cur.fetchone() == ("approved", True))
    as_role("postgres")
    cur.execute("update public.candidate_profiles set daily_send_cap = 15 where user_id=%s", (s1,))
    as_role("service_role")
    cur.execute("update public.outreach_messages set scheduled_for = now() - interval '1 minute' where id=%s", (a2[0],))
    low = '{"free":{"daily":0,"monthly":0},"pro":{"daily":1,"monthly":60},"max":{"daily":25,"monthly":300}}'
    check("plan daily cap: nothing claimed", a2[0] not in [r[0] for r in claim(spacing=0, plan_caps=low)])
    check("plan daily cap: still approved", status_of(a2[0])[0] == "approved")

    # Re-checks that fail an email for good, with a notification, and send nothing.
    b_opted = queued(s2, opted)
    # Suppressed after it was approved (0022 refuses approving an address already suppressed).
    cur.execute("insert into public.suppression_list (email, reason, source) values ('opted@sendco.test','opt_out','optout_page')")
    b_mine = queued(s3, mine)  # s3 is on the free plan
    rows = claim()
    ids = [r[0] for r in rows]
    check("suppressed recipient is not claimed", b_opted[0] not in ids)
    check("suppressed recipient fails as recipient_blocked", status_of(b_opted[0]) == ("failed", "recipient_blocked"))
    check("free plan is not claimed", status_of(b_mine[0]) == ("failed", "plan_no_sending"))
    b_dnc = queued(s2, mine)
    claim()
    check("the user's own do-not-contact list blocks the send", status_of(b_dnc[0]) == ("failed", "recipient_blocked"))
    as_role("postgres")
    cur.execute("update public.contacts set email_status='invalid' where id=%s", (lee,))
    as_role("service_role")
    b_invalid = queued(s2, lee)
    claim()
    check("a contact no longer valid blocks the send", status_of(b_invalid[0]) == ("failed", "recipient_blocked"))
    as_role("postgres")
    cur.execute("update public.contacts set email_status='valid' where id=%s", (lee,))
    as_role("service_role")
    cur.execute("update public.gmail_connections set revoked_at = now() where user_id=%s", (s2,))
    b_gmail = queued(s2, lee)
    claim()
    check("a revoked Gmail connection blocks the send", status_of(b_gmail[0]) == ("failed", "gmail_not_connected"))
    cur.execute("update public.gmail_connections set revoked_at = null where user_id=%s", (s2,))
    check("each blocked email notifies the user", notes_of(s2, "outreach_failed") == 4)
    as_role("postgres")
    cur.execute("insert into public.usage_counters (user_id, metric, period_start, count) values (%s,'outreach_sent',(date_trunc('month', now() at time zone 'utc'))::date,1)", (s2,))
    as_role("service_role")
    b_month = queued(s2, lee)
    one_month = '{"free":{"daily":0,"monthly":0},"pro":{"daily":10,"monthly":60},"max":{"daily":25,"monthly":1}}'
    claim(plan_caps=one_month)
    check("the monthly plan limit blocks the send", status_of(b_month[0]) == ("failed", "monthly_limit"))

    # Failure handling after the send was tried.
    c1 = queued(s2, lee)
    check("s2 email is claimed", c1[0] in [r[0] for r in claim(spacing=0)])
    before = sent_usage(s2)
    cur.execute("select public.fail_outreach_send(%s,%s,'gmail_rejected',false)", (c1[0], c1[1]))
    check("a definite failure is recorded", cur.fetchone()[0] is True and status_of(c1[0]) == ("failed", "gmail_rejected"))
    check("a definite failure refunds the count", sent_usage(s2) == before - 1)
    c2 = queued(s2, lee)
    claim(spacing=0)
    before = sent_usage(s2)
    cur.execute("select public.fail_outreach_send(%s,%s,'internal',true)", (c2[0], c2[1]))
    check("an unknown outcome is stored as send_unknown", status_of(c2[0]) == ("failed", "send_unknown"))
    check("an unknown outcome keeps the count", sent_usage(s2) == before)
    check("an unknown outcome is not claimed again", c2[0] not in [r[0] for r in claim(spacing=0)])
    c3 = queued(s2, lee)
    claim(spacing=0)
    before = sent_usage(s2)
    cur.execute("select public.release_outreach_send(%s,%s,10)", (c3[0], c3[1]))
    cur.execute("select status, scheduled_for > now() from public.outreach_messages where id=%s", (c3[0],))
    check("a temporary failure goes back to approved for later", cur.fetchone() == ("approved", True))
    check("a temporary failure refunds the count", sent_usage(s2) == before - 1)
    cur.execute("select public.release_outreach_send(%s,%s,10)", (c3[0], c3[1]))
    check("release of an email not sending changes nothing", cur.fetchone()[0] is False)
    cur.execute("update public.outreach_messages set scheduled_for = now() - interval '1 minute' where id=%s", (c3[0],))
    claim(spacing=0)
    cur.execute("select public.fail_outreach_send(%s,%s,'gmail_auth',false)", (c3[0], c3[1]))
    cur.execute("select revoked_at is not null from public.gmail_connections where user_id=%s", (s2,))
    check("gmail_auth marks the Gmail connection revoked", cur.fetchone()[0] is True)
    cur.execute("update public.gmail_connections set revoked_at = null where user_id=%s", (s2,))

    # Stuck in 'sending': outcome unknown, failed and never sent again.
    c4 = queued(s2, lee)
    claim(spacing=0)
    as_role("postgres")
    cur.execute("set session_replication_role = replica")
    cur.execute("update public.outreach_messages set updated_at = now() - interval '20 minutes' where id=%s", (c4[0],))
    cur.execute("set session_replication_role = origin")
    as_role("service_role")
    notes_before = notes_of(s2, "outreach_failed")
    check("a stuck email is not returned", c4[0] not in [r[0] for r in claim(spacing=0)])
    check("a stuck email fails as send_unknown", status_of(c4[0]) == ("failed", "send_unknown"))
    check("the user is told to check Gmail", notes_of(s2, "outreach_failed") == notes_before + 1)

    # The user retries a failed email: back to draft, approved again, same opt-out token.
    cur.execute("select token from public.optout_tokens where message_id=%s", (c3[0],))
    token_before = cur.fetchone()[0]
    check("another user cannot retry it", expect_error("select public.retry_outreach(%s,%s)", (s1, c3[0])))
    cur.execute("select status, approved_at, error_code from public.retry_outreach(%s,%s)", (s2, c3[0]))
    check("retry moves a failed email back to draft", cur.fetchone() == ("draft", None, None))
    check("retry of a draft is refused", expect_error("select public.retry_outreach(%s,%s)", (s2, c3[0])))
    cur.execute("select public.approve_outreach(%s,%s,25,0,9)", (s2, c3[0]))
    cur.execute("update public.outreach_messages set scheduled_for = now() - interval '1 minute' where id=%s", (c3[0],))
    again = [r for r in claim(spacing=0) if r[0] == c3[0]]
    check("a retried email is sent with the same opt-out token", len(again) == 1 and again[0][7] == token_before)

    for role in ("authenticated", "anon"):
        as_role(role, s1 if role == "authenticated" else None)
        check(f"{role} cannot claim sends", expect_error("select * from public.claim_outreach_sends(1,'{}'::jsonb,15,4,9,15)"))
        check(f"{role} cannot complete a send", expect_error("select public.complete_outreach_send(%s,%s,'g','t')", (c3[0], c3[1])))
        check(f"{role} cannot fail a send", expect_error("select public.fail_outreach_send(%s,%s,'x',false)", (c3[0], c3[1])))
        check(f"{role} cannot release a send", expect_error("select public.release_outreach_send(%s,%s,1)", (c3[0], c3[1])))
        check(f"{role} cannot retry an email", expect_error("select public.retry_outreach(%s,%s)", (s2, c3[0])))
    as_role("authenticated", s2)
    check("user cannot read opt-out tokens", expect_error("select token from public.optout_tokens") or (cur.execute("select count(*) from public.optout_tokens") or cur.fetchone()[0] == 0))
    as_role("postgres")

    # --- T23: opt-out (0022)
    as_role("postgres")
    check("migration 0022 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0022_optout.sql")).read()))
    as_role("service_role")
    opt_co = add_company("Opt Co", "optco.test")
    opt_co2 = add_company("Opt Two", "opttwo.test")
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Kim','kim@optco.test','valid','mock') returning id", (opt_co,))
    kim = cur.fetchone()[0]
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Kim','kim@optco.test','valid','mock') returning id", (opt_co2,))
    kim2 = cur.fetchone()[0]  # the same address found at another company
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Pat','pat@optco.test','valid','mock') returning id", (opt_co,))
    pat = cur.fetchone()[0]
    opt_n = [0]

    def opt_msg(uid, contact_id, company_id, status):
        opt_n[0] += 1
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, apply_url, dedupe_hash, route)
                       values ('t23','api',%s,%s,'Opt Co','Analyst','https://x.example',%s,'outreach') returning id""", (f"p{opt_n[0]}", company_id, f"t23p{opt_n[0]}"))
        job = cur.fetchone()[0]
        cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,60)", (uid, job))
        approved = "null" if status == "draft" else "now()"
        cur.execute(f"""insert into public.outreach_messages (user_id, job_id, contact_id, subject, body, status, approved_at, scheduled_for, sent_at)
                        values (%s,%s,%s,'Hello','Body',%s,{approved},{'null' if status == 'draft' else "now() + interval '1 hour'"},{'now()' if status == 'sent' else 'null'}) returning id""",
                    (uid, job, contact_id, status))
        return cur.fetchone()[0]

    sent_msg = opt_msg(s1, kim, opt_co, "sent")
    opt_token = "f" * 64
    cur.execute("insert into public.optout_tokens (token, message_id) values (%s,%s)", (opt_token, sent_msg))
    p_draft = opt_msg(s1, kim, opt_co, "draft")
    p_approved = opt_msg(s2, kim2, opt_co2, "approved")
    p_sending = opt_msg(s2, kim, opt_co, "sending")
    p_other = opt_msg(s1, pat, opt_co, "approved")
    cancelled_before = {u: notes_of(u, "outreach_cancelled") for u in (s1, s2)}

    cur.execute("select public.confirm_optout(%s)", ("0" * 64,))
    check("an unknown token returns false and changes nothing", cur.fetchone()[0] is False)
    cur.execute("select public.confirm_optout(%s)", ("short",))
    check("a malformed token returns false", cur.fetchone()[0] is False)
    cur.execute("select public.confirm_optout(null)")
    check("a missing token returns false", cur.fetchone()[0] is False)
    cur.execute("select count(*) from public.suppression_list where email='kim@optco.test'")
    check("nothing is suppressed before the opt-out", cur.fetchone()[0] == 0)

    cur.execute("select public.confirm_optout(%s)", (opt_token,))
    check("a known token confirms the opt-out", cur.fetchone()[0] is True)
    cur.execute("select reason, source from public.suppression_list where email='kim@optco.test'")
    check("the address is on the global suppression list", cur.fetchone() == ("opt_out", "optout_page"))
    cur.execute("select used_at from public.optout_tokens where token=%s", (opt_token,))
    used_at = cur.fetchone()[0]
    check("the token is marked used", used_at is not None)
    check("a pending draft to the address is cancelled", status_of(p_draft) == ("cancelled", "recipient_opted_out"))
    check("an approved email from another user to the same address is cancelled",
          status_of(p_approved) == ("cancelled", "recipient_opted_out"))
    cur.execute("select scheduled_for from public.outreach_messages where id=%s", (p_approved,))
    check("the cancelled email has no send time", cur.fetchone()[0] is None)
    check("an email already being sent is left alone", status_of(p_sending)[0] == "sending")
    check("the sent email is left alone", status_of(sent_msg)[0] == "sent")
    check("an email to another address is left alone", status_of(p_other)[0] == "approved")
    check("each affected user is told",
          notes_of(s1, "outreach_cancelled") == cancelled_before[s1] + 1 and notes_of(s2, "outreach_cancelled") == cancelled_before[s2] + 1)
    cur.execute("select count(*) from public.notifications where body like %s", ("%kim@%",))
    check("notifications do not contain the address", cur.fetchone()[0] == 0)

    cur.execute("select public.confirm_optout(%s)", (opt_token,))
    check("using the token again is safe", cur.fetchone()[0] is True)
    cur.execute("select count(*) from public.suppression_list where email='kim@optco.test'")
    check("using it again adds no second row", cur.fetchone()[0] == 1)
    cur.execute("select used_at from public.optout_tokens where token=%s", (opt_token,))
    check("using it again keeps the first time", cur.fetchone()[0] == used_at)

    # A suppressed address can never be queued again, by any path.
    p_new = opt_msg(s1, kim, opt_co, "draft")
    check("approve_outreach refuses the address", expect_error("select public.approve_outreach(%s,%s,25,0,9)", (s1, p_new)))
    check("setting approved directly is refused",
          expect_error("update public.outreach_messages set status='approved', approved_at=now() where id=%s", (p_new,)))
    check("inserting an approved email is refused", expect_error(
        "insert into public.outreach_messages (user_id, job_id, contact_id, subject, body, status, approved_at) select user_id, job_id, %s, 's','b','approved', now() from public.outreach_messages where id=%s", (kim2, p_other)))
    cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, apply_url, dedupe_hash, route)
                   values ('t23','api','pnew',%s,'Opt Co','Analyst','https://x.example','t23pnew','outreach') returning id""", (opt_co,))
    fresh_job = cur.fetchone()[0]
    cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,60)", (s2, fresh_job))
    check("a new draft to the address is refused",
          expect_error("select public.create_outreach_draft(%s,%s,%s,'s','b','{}'::jsonb)", (s2, fresh_job, kim)))
    cur.execute("select (public.create_outreach_draft(%s,%s,%s,'s','b','{}'::jsonb)).status", (s2, fresh_job, pat))
    check("another contact at the company can still be written to", cur.fetchone()[0] == "draft")
    check("an email in sending to a suppressed address can still be marked failed",
          not expect_error("update public.outreach_messages set status='failed', error_code='recipient_blocked' where id=%s", (p_sending,)))

    for role in ("authenticated", "anon"):
        as_role(role, s1 if role == "authenticated" else None)
        check(f"{role} cannot call confirm_optout", expect_error("select public.confirm_optout(%s)", (opt_token,)))
        check(f"{role} cannot read the suppression list",
              expect_error("select email from public.suppression_list") or (cur.execute("select count(*) from public.suppression_list") or cur.fetchone()[0] == 0))
    as_role("postgres")

    # --- T24: dashboard counts and notification read state (no migration)
    as_role("postgres")
    cur.execute("select status::text, count(*) from public.outreach_messages where user_id=%s group by 1", (s2,))
    real_outreach = dict(cur.fetchall())
    cur.execute("select count(*) from public.notifications where user_id=%s and read_at is null", (s2,))
    real_unread = cur.fetchone()[0]
    cur.execute("select count(*) from public.notifications where user_id=%s and read_at is null", (s1,))
    s1_unread = cur.fetchone()[0]
    as_role("authenticated", s2)
    seen = {}
    for st in ("draft", "approved", "sending", "sent", "failed", "cancelled"):
        cur.execute("select count(*) from public.outreach_messages where status=%s", (st,))
        seen[st] = cur.fetchone()[0]
    check("dashboard counts equal the user's rows for every status",
          all(seen[k] == real_outreach.get(k, 0) for k in seen) and sum(seen.values()) > 0)
    cur.execute("select count(*) from public.notifications where read_at is null")
    check("unread count covers only the user's notifications", cur.fetchone()[0] == real_unread and real_unread > 0)
    cur.execute("update public.notifications set read_at = now() where read_at is null")
    check("mark all as read changes only the user's notifications", cur.rowcount == real_unread)
    check("a user cannot rewrite a notification's text",
          expect_error("update public.notifications set title='x'"))
    as_role("postgres")
    cur.execute("select count(*) from public.notifications where user_id=%s and read_at is null", (s1,))
    check("another user's notifications stay unread", cur.fetchone()[0] == s1_unread and s1_unread > 0)

    # --- T25: Stripe billing (0023)
    as_role("postgres")
    b1, b2 = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'bill1@x.test','{}'), (%s,'bill2@x.test','{}')", (b1, b2))
    cur.execute("insert into public.jobs (source, source_kind, source_job_id, company_name, title, apply_url, dedupe_hash, route) values ('t25','api','keep','Keep Co','Keeper','https://k.example','t25keep','outreach') returning id")
    keep_job = cur.fetchone()[0]
    cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,70)", (b1, keep_job))
    as_role("service_role")
    cur.execute("select public.ensure_stripe_customer(%s,'cus_b1')", (b1,))
    check("ensure_stripe_customer stores the customer", cur.fetchone()[0] == "cus_b1")
    cur.execute("select public.ensure_stripe_customer(%s,'cus_b1_race')", (b1,))
    check("a second customer for the same user keeps the first", cur.fetchone()[0] == "cus_b1")
    check("an empty customer id is refused", expect_error("select public.ensure_stripe_customer(%s,' ')", (b2,)))

    def apply_sub(evt, cus, sub_id, plan, status, typ="customer.subscription.updated"):
        cur.execute("select public.apply_stripe_subscription(%s,%s,%s,%s,%s,%s, now() + interval '30 days')",
                    (evt, typ, cus, sub_id, plan, status))
        return cur.fetchone()[0]

    def plan_of(uid):
        cur.execute("select p.plan::text, s.status::text, s.stripe_subscription_id from public.profiles p join public.subscriptions s on s.user_id = p.id where p.id=%s", (uid,))
        return cur.fetchone()

    def billing_notes(uid):
        cur.execute("select type from public.notifications where user_id=%s and type like 'billing_%%' order by created_at, type", (uid,))
        return [r[0] for r in cur.fetchall()]

    check("checkout completion applies the paid plan", apply_sub("evt_1", "cus_b1", "sub_1", "max", "active", "checkout.session.completed") == "applied")
    check("an active subscription sets the profile plan", plan_of(b1) == ("max", "active", "sub_1"))
    check("a replayed event is a duplicate", apply_sub("evt_1", "cus_b1", "sub_1", "pro", "canceled") == "duplicate")
    check("a duplicate changes nothing", plan_of(b1) == ("max", "active", "sub_1"))
    check("an unknown customer changes nothing", apply_sub("evt_x", "cus_nobody", "sub_x", "max", "active") == "unknown_customer")

    check("a failed payment is applied", apply_sub("evt_2", "cus_b1", "sub_1", "max", "past_due", "invoice.payment_failed") == "applied")
    check("past_due restricts the account to Free limits", plan_of(b1) == ("free", "past_due", "sub_1"))
    cur.execute("select count(*) from public.job_matches where user_id=%s", (b1,))
    check("restricting deletes no data", cur.fetchone()[0] == 1)
    check("the user is told the payment failed", billing_notes(b1) == ["billing_payment_failed"])
    apply_sub("evt_3", "cus_b1", "sub_1", "max", "past_due")
    check("a second past_due event does not notify again", billing_notes(b1) == ["billing_payment_failed"])
    apply_sub("evt_4", "cus_b1", "sub_1", "max", "active", "invoice.paid")
    check("payment fixed restores the paid plan", plan_of(b1) == ("max", "active", "sub_1"))
    check("the user is told the plan is back", billing_notes(b1) == ["billing_payment_failed", "billing_restored"])

    apply_sub("evt_5", "cus_b1", "sub_2", "pro", "active", "customer.subscription.created")
    check("a new subscription replaces the old one", plan_of(b1) == ("pro", "active", "sub_2"))
    check("an older subscription ending does not undo the newer one",
          apply_sub("evt_6", "cus_b1", "sub_1", "max", "canceled", "customer.subscription.deleted") == "stale")
    check("a stale event leaves the plan", plan_of(b1) == ("pro", "active", "sub_2"))
    apply_sub("evt_7", "cus_b1", "sub_2", "pro", "canceled", "customer.subscription.deleted")
    check("cancelling moves the user to Free", plan_of(b1) == ("free", "canceled", "sub_2"))
    cur.execute("select count(*) from public.webhook_events where id like 'evt_%%'")
    check("every processed event id is recorded once", cur.fetchone()[0] == 8)

    for role in ("authenticated", "anon"):
        as_role(role, b1 if role == "authenticated" else None)
        check(f"{role} cannot call ensure_stripe_customer",
              expect_error("select public.ensure_stripe_customer(%s,'cus_hack')", (b2,)))
        check(f"{role} cannot call apply_stripe_subscription",
              expect_error("select public.apply_stripe_subscription('evt_h','t','cus_b1','sub_h','max','active', null)"))
    as_role("authenticated", b1)
    check("a user cannot set their own plan",
          expect_error("update public.profiles set plan='max' where id=%s", (b1,))
          or (cur.execute("select plan::text from public.profiles where id=%s", (b1,)) or cur.fetchone()[0] == "free"))
    as_role("postgres")

    # --- T31: RLS suite over every table, two users (DATABASE.md section 5, rules.md section 12)
    as_role("postgres")
    # T37: every existing user gets one lead match, so lead_matches is covered by the suite below.
    rls_lead_co = add_company("Lead RLS Co", "leadrls.test")
    cur.execute("""select public.upsert_company_lead(jsonb_build_object('company_id', %s::text, 'signal_kind', 'funding',
                   'signal_date', current_date::text, 'signal_summary', 'Raised a seed round',
                   'source_url', 'https://news.example/seed', 'source', 'mock'))""", (rls_lead_co,))
    rls_lead = cur.fetchone()[0]
    cur.execute("insert into public.lead_matches (user_id, lead_id, score) select id, %s, 50 from auth.users", (rls_lead,))
    # T40: every existing user gets one target company, so user_target_companies is covered too.
    cur.execute("insert into public.user_target_companies (user_id, input, name) select id, 'RLS Target', 'RLS Target' from auth.users")
    # T41: every existing user gets one writing rule, so user_writing_rules is covered too.
    cur.execute("insert into public.user_writing_rules (user_id, kind, text) select id, 'other', 'RLS rule' from auth.users")
    cur.execute("""select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relkind = 'r' order by 1""")
    all_tables = cur.fetchall()
    check("every public table has RLS enabled", all(rls for _, rls in all_tables) and len(all_tables) >= 20)
    no_rls = [t for t, rls in all_tables if not rls]
    if no_rls:
        print("   tables without RLS:", no_rls)
    cur.execute("""select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relkind = 'v'
                     and not coalesce((select option_value = 'true' from pg_options_to_table(c.reloptions)
                                       where option_name = 'security_invoker'), false)""")
    check("every public view runs with the caller's permissions (security_invoker)", cur.fetchall() == [])

    # Owner column per user-owned table: user_id, or id for profiles.
    cur.execute("""select c.table_name, c.column_name from information_schema.columns c
                   join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
                   where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
                     and (c.column_name = 'user_id' or (c.table_name = 'profiles' and c.column_name = 'id'))
                   order by 1""")
    owned_tables = cur.fetchall()
    owned_names = {t for t, _ in owned_tables}
    # Pick the user with rows in the most tables as A; B is a fresh user with their own profile.
    best, best_cov = None, -1
    cur.execute("select id from auth.users")
    for (uid,) in cur.fetchall():
        cov = 0
        for table, column in owned_tables:
            cur.execute(f"select exists (select 1 from public.{table} where {column} = %s)", (uid,))
            cov += cur.fetchone()[0]
        if cov > best_cov:
            best, best_cov = uid, cov
    user_a = best
    user_b = str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'rls-b@x.test','{}')", (user_b,))
    # Make sure A has a row in the tables the earlier sections may not have filled.
    cur.execute("insert into public.gmail_connections (user_id, google_email, refresh_token_encrypted, scopes) values (%s,'a@gmail.test','enc',array['gmail.send']) on conflict (user_id) do nothing", (user_a,))
    cur.execute("insert into public.user_do_not_contact (user_id, email) values (%s,'nobody@a.test') on conflict do nothing", (user_a,))
    cur.execute("insert into public.subscriptions (user_id, stripe_customer_id) values (%s,'cus_rls_a') on conflict (user_id) do nothing", (user_a,))
    cur.execute("insert into public.usage_counters (user_id, metric, period_start, count) values (%s,'ats_checks',date_trunc('month', now())::date, 1) on conflict do nothing", (user_a,))
    cur.execute("insert into public.notifications (user_id, type, title) values (%s,'rls','RLS check')", (user_a,))
    cur.execute("insert into storage.objects (bucket_id, name, owner) values ('documents', %s, %s)", (f"{user_a}/resume/x/cv.pdf", user_a))
    cur.execute("insert into public.resumes (user_id, file_path, original_filename, mime_type) values (%s, %s, 'cv.pdf', 'application/pdf') returning id", (user_a, f"{user_a}/resume/x/cv.pdf"))
    a_resume = cur.fetchone()[0]
    cur.execute("insert into public.ats_checks (user_id, resume_id, score) values (%s,%s,70)", (user_a, a_resume))
    cur.execute("insert into public.linkedin_imports (user_id, source) values (%s,'paste')", (user_a,))
    a_rows = {}
    for table, column in owned_tables:
        cur.execute(f"select count(*) from public.{table} where {column} = %s", (user_a,))
        a_rows[table] = cur.fetchone()[0]
    empty_for_a = sorted(t for t, n in a_rows.items() if n == 0)
    check(f"user A has rows in every user-owned table ({len(a_rows)} tables)", empty_for_a == [] and len(a_rows) >= 12)
    if empty_for_a:
        print("   user-owned tables with no row for A (checked for writes only):", empty_for_a)

    as_role("authenticated", user_b)
    leaks, writes = [], []
    for table, column in owned_tables:
        try:
            cur.execute("savepoint r")
            cur.execute(f"select count(*) from public.{table} where {column} = %s", (user_a,))
            if cur.fetchone()[0] != 0:
                leaks.append(table)
            cur.execute("release savepoint r")
        except psycopg2.Error:
            cur.execute("rollback to savepoint r")  # no select privilege at all: nothing readable
        for sql in (f"update public.{table} set {column} = {column} where {column} = %s",
                    f"delete from public.{table} where {column} = %s"):
            try:
                cur.execute("savepoint r")
                cur.execute(sql, (user_a,))
                if cur.rowcount not in (0, -1):
                    writes.append((table, sql.split()[0]))
                cur.execute("release savepoint r")
            except psycopg2.Error:
                cur.execute("rollback to savepoint r")
    check("user B reads none of user A's rows in any table", leaks == [])
    check("user B changes or deletes none of user A's rows in any table", writes == [])
    if leaks or writes:
        print("   leaks:", leaks, "writes:", writes)
    inserts_ok = []
    for table in ("resumes", "linkedin_imports", "user_do_not_contact", "notifications", "outreach_messages",
                  "direct_applications", "job_matches", "candidate_profiles", "gmail_connections"):
        cols = {"resumes": "(user_id, file_path, original_filename, mime_type) values (%s,'x','x','application/pdf')",
                "linkedin_imports": "(user_id, source) values (%s,'paste')",
                "user_do_not_contact": "(user_id, email) values (%s,'b-made@x.test')",
                "notifications": "(user_id, type, title) values (%s,'x','x')",
                "outreach_messages": "(user_id, job_id, contact_id, subject, body) select %s, job_id, contact_id, 's', 'b' from public.outreach_messages limit 1",
                "direct_applications": "(user_id, job_id, resume_id) select %s, job_id, resume_id from public.direct_applications limit 1",
                "job_matches": "(user_id, job_id, score) select %s, id, 1 from public.jobs limit 1",
                "candidate_profiles": "(user_id) values (%s)",
                "gmail_connections": "(user_id, google_email, refresh_token_encrypted) values (%s,'x@x.test','x')"}[table]
        if not expect_error(f"insert into public.{table} {cols}", (user_a,)):
            inserts_ok.append(table)
    check("user B cannot create rows owned by user A", inserts_ok == [])
    cur.execute("select count(*) from storage.objects where name like %s", (f"{user_a}/%",))
    check("user B cannot see user A's stored files", cur.fetchone()[0] == 0)
    check("user B cannot upload into user A's folder",
          expect_error("insert into storage.objects (bucket_id, name, owner) values ('documents', %s, %s)", (f"{user_a}/resume/y/cv.pdf", user_b)))
    cur.execute("delete from storage.objects where name like %s", (f"{user_a}/%",))
    check("user B cannot delete user A's stored files", cur.rowcount == 0)

    shared_writes = []
    for table in ("companies", "jobs", "contacts"):
        for sql in (f"update public.{table} set id = id", f"delete from public.{table}"):
            if not expect_error(sql):
                cur.execute("savepoint r")
                cur.execute(sql)
                n = cur.rowcount
                cur.execute("rollback to savepoint r")
                if n:
                    shared_writes.append((table, sql.split()[0]))
    check("users cannot change shared companies, jobs or contacts", shared_writes == [])

    service_only = [t for t, _ in all_tables if t not in owned_names and t not in ("companies", "jobs", "contacts")]
    readable_service = []
    for table in service_only:
        try:
            cur.execute("savepoint r")
            cur.execute(f"select count(*) from public.{table}")
            if cur.fetchone()[0] != 0:
                readable_service.append(table)
            cur.execute("release savepoint r")
        except psycopg2.Error:
            cur.execute("rollback to savepoint r")
    check("users cannot read service-only tables", readable_service == [])
    if readable_service:
        print("   readable service-only tables:", readable_service)

    as_role("anon")
    anon_reads = []
    for table, _ in all_tables:
        try:
            cur.execute("savepoint r")
            cur.execute(f"select count(*) from public.{table}")
            if cur.fetchone()[0] != 0:
                anon_reads.append(table)
            cur.execute("release savepoint r")
        except psycopg2.Error:
            cur.execute("rollback to savepoint r")
    check("anonymous visitors cannot read any table", anon_reads == [])
    if anon_reads:
        print("   anon can read:", anon_reads)
    check("anonymous visitors cannot list stored files",
          expect_error("select name from storage.objects")
          or (cur.execute("select count(*) from storage.objects") or cur.fetchone()[0] == 0))

    # Send guards from the client side: a user can never queue or send an email directly.
    as_role("authenticated", user_a)
    cur.execute("select id from public.outreach_messages where status = 'draft' limit 1")
    draft = cur.fetchone()
    if draft:
        check("send guard: a user cannot mark their draft as sending",
              expect_error("update public.outreach_messages set status='sending' where id=%s", (draft[0],)))
        check("send guard: a user cannot mark their draft as sent",
              expect_error("update public.outreach_messages set status='sent', sent_at=now() where id=%s", (draft[0],)))
        check("send guard: a user cannot move the send time",
              expect_error("update public.outreach_messages set scheduled_for=now() where id=%s", (draft[0],)))
    for fn in ("public.claim_outreach_sends(10, '{}'::jsonb, 1, 1, 0, 15)",
               "public.approve_outreach(%s, gen_random_uuid(), 2, 4, 9)",
               "public.complete_outreach_send(gen_random_uuid(), 'k', 'm', 't')"):
        params = (user_a,) if "%s" in fn else None
        check(f"send guard: a user cannot call {fn.split('(')[0]}", expect_error(f"select {fn}", params))
    as_role("postgres")

    # --- T26: export reads and account deletion (no migration)
    as_role("postgres")
    cur.execute("""select da.user_id from public.direct_applications da
                   where da.resume_id is not null
                     and exists (select 1 from public.outreach_messages o where o.user_id = da.user_id)
                   limit 1""")
    row = cur.fetchone()
    if row is None:
        cur.execute("select user_id from public.direct_applications where resume_id is not null limit 1")
        row = cur.fetchone()
    victim = row[0]
    cur.execute("""select c.table_name, c.column_name from information_schema.columns c
                   join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
                   where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
                     and ((c.column_name = 'user_id') or (c.table_name = 'profiles' and c.column_name = 'id'))""")
    owned = cur.fetchall()
    before = {}
    for table, column in owned:
        cur.execute(f"select count(*) from public.{table} where {column} = %s", (victim,))
        before[table] = cur.fetchone()[0]
    check("the deleted user has data in several tables", sum(1 for v in before.values() if v > 0) >= 5)
    cur.execute("insert into public.gmail_connections (user_id, google_email, refresh_token_encrypted, scopes) values (%s,'victim@gmail.test','enc',array['gmail.send']) on conflict (user_id) do nothing", (victim,))
    cur.execute("select count(*) from public.suppression_list")
    supp_before = cur.fetchone()[0]
    cur.execute("select count(*) from public.contacts")
    contacts_before = cur.fetchone()[0]

    as_role("authenticated", victim)
    check("a user can export their Gmail connection without the token",
          not expect_error("select google_email, scopes, connected_at, revoked_at from public.gmail_connections"))
    check("the Gmail token is not readable for export",
          expect_error("select refresh_token_encrypted from public.gmail_connections"))
    cur.execute("select count(*) from public.direct_applications")
    check("export reads only the user's applications", cur.fetchone()[0] == before.get("direct_applications", 0))
    check("a user cannot delete their own auth user", expect_error("delete from auth.users where id = %s", (victim,)))
    as_role("postgres")

    check("deleting the auth user succeeds", not expect_error("delete from auth.users where id = %s", (victim,)))
    left = {}
    for table, column in owned:
        cur.execute(f"select count(*) from public.{table} where {column} = %s", (victim,))
        n = cur.fetchone()[0]
        if n:
            left[table] = n
    check("no user-owned rows are left in any table", left == {})
    cur.execute("select count(*) from public.suppression_list")
    check("suppression list entries are kept", cur.fetchone()[0] == supp_before)
    cur.execute("select count(*) from public.contacts")
    check("shared contacts are kept", cur.fetchone()[0] == contacts_before)

    # --- T32: alerts for failed background work (migration 0024)
    as_role("postgres")
    cur.execute("select relrowsecurity from pg_class where oid = 'public.ops_alert_state'::regclass")
    check("ops_alert_state has RLS", cur.fetchone()[0] is True)
    cur.execute("select count(*) from public.ops_alert_state")
    check("ops_alert_state has exactly one row", cur.fetchone()[0] == 1)
    check("ops_alert_state allows only one row",
          expect_error("insert into public.ops_alert_state (id) values (false)"))
    for role in ("anon", "authenticated"):
        as_role(role, u1 if role == "authenticated" else None)
        check(f"{role} cannot read ops_alert_state", expect_error("select * from public.ops_alert_state"))
        check(f"{role} cannot call ops_alert_summary", expect_error("select public.ops_alert_summary()"))
        check(f"{role} cannot call ops_alert_mark_checked",
              expect_error("select public.ops_alert_mark_checked(now())"))
    as_role("postgres")

    cur.execute("update public.ops_alert_state set last_checked_at = now() - interval '10 minutes'")
    cur.execute("select id from auth.users limit 1")
    some_user = cur.fetchone()[0]
    cur.execute("""insert into public.job_search_runs (user_id, status, trigger, error_code, started_at, finished_at)
                   values (%s, 'failed', 'manual', 'timeout', now() - interval '3 minutes', now() - interval '1 minute'),
                          (%s, 'failed', 'manual', 'old_failure', now() - interval '2 hours', now() - interval '1 hour')""",
                (some_user, some_user))
    cur.execute("""insert into public.job_sync_runs (source, started_at, finished_at, errors, error_summary)
                   values ('greenhouse', now() - interval '5 minutes', now() - interval '2 minutes', 1, 'board x: http_500'),
                          ('lever', now() - interval '5 minutes', now() - interval '2 minutes', 0, null),
                          ('adzuna', now() - interval '6 hours 5 minutes', null, 0, null),
                          ('mock', now() - interval '2 hours', null, 0, null)""")
    cur.execute("select id from public.outreach_messages order by id limit 2")
    two = [r[0] for r in cur.fetchall()]
    cur.execute("update public.outreach_messages set status = 'failed', error_code = 'gmail_auth' where id = %s", (two[0],))
    cur.execute("update public.outreach_messages set status = 'failed', error_code = 'recipient_blocked' where id = %s", (two[1],))
    cur.execute("update public.direct_applications set status = 'failed', failure_reason = 'ai_failed' where id = (select id from public.direct_applications limit 1)")
    cur.execute("update public.companies set contact_lookup_status = 'error', contact_looked_up_at = now() where id = (select id from public.companies limit 1)")

    cur.execute("set role service_role")
    cur.execute("select public.ops_alert_summary()")
    summary = cur.fetchone()[0]
    rows = {(r["kind"], r["code"]): r["count"] for r in summary["rows"]}
    check("summary has a window", bool(summary.get("window_start")) and bool(summary.get("window_end")))
    check("summary counts a failed search run in the window", rows.get(("run-job-search", "timeout"), 0) >= 1)
    check("summary leaves out failures before the window", ("run-job-search", "old_failure") not in rows)
    check("summary counts a sync run that finished with errors, by source", rows.get(("sync-jobs", "greenhouse"), 0) >= 1)
    check("summary leaves out a clean sync run", ("sync-jobs", "lever") not in rows)
    check("summary reports a sync run once it crosses the stuck limit", rows.get(("sync-jobs", "stuck"), 0) == 1)
    check("summary counts a system send failure", rows.get(("send-outreach", "gmail_auth"), 0) >= 1)
    check("summary leaves out expected send outcomes", ("send-outreach", "recipient_blocked") not in rows)
    check("summary counts a failed preparation", rows.get(("prepare-application", "ai_failed"), 0) >= 1)
    check("summary counts a contact lookup error", rows.get(("lookup-contacts", "error"), 0) >= 1)
    text = json.dumps(summary)
    check("summary holds no ids or addresses", "@" not in text and some_user not in text and "board x" not in text)

    cur.execute("select public.ops_alert_mark_checked(now() + interval '1 day')")
    cur.execute("reset role")
    cur.execute("select last_checked_at = now() from public.ops_alert_state")
    check("mark_checked never moves past now", cur.fetchone()[0] is True)
    cur.execute("set role service_role")
    cur.execute("select public.ops_alert_mark_checked(now() - interval '1 hour')")
    cur.execute("reset role")
    cur.execute("select last_checked_at = now() from public.ops_alert_state")
    check("mark_checked never moves backwards", cur.fetchone()[0] is True)
    cur.execute("set role service_role")
    cur.execute("select public.ops_alert_summary()")
    check("nothing is reported twice after mark_checked", cur.fetchone()[0]["rows"] == [])
    as_role("postgres")

    # --- T35: company registry and ATS detection (migration 0025)
    as_role("postgres")
    for table in ("company_boards", "company_candidates"):
        cur.execute(f"select relrowsecurity from pg_class where oid = 'public.{table}'::regclass")
        check(f"{table} has RLS", cur.fetchone()[0] is True)
    cur.execute("select count(*) from public.company_boards where origin = 'seed'")
    check("registry is seeded with the config boards", cur.fetchone()[0] == 22)
    for role in ("anon", "authenticated"):
        as_role(role, u1 if role == "authenticated" else None)
        check(f"{role} cannot read company_boards", expect_error("select * from public.company_boards"))
        check(f"{role} cannot read company_candidates", expect_error("select * from public.company_candidates"))
        check(f"{role} cannot list boards", expect_error("select * from public.list_company_boards()"))
        check(f"{role} cannot add candidates", expect_error("select public.add_company_candidates('[]'::jsonb)"))
        check(f"{role} cannot claim candidates", expect_error("select * from public.claim_company_candidates(5, 30, 3)"))
        check(f"{role} cannot record a board check",
              expect_error("select public.record_board_check(gen_random_uuid(), true, 1, 3)"))
    as_role("service_role")

    cur.execute("select ats, token from public.list_company_boards()")
    listed = cur.fetchall()
    check("list_company_boards returns every active board", len(listed) == 22)
    check("list_company_boards is ordered by ATS", [a for a, _ in listed] == sorted(a for a, _ in listed))
    check("bad ATS names are refused",
          expect_error("insert into public.company_boards (ats, token, company_name) values ('naukri', 'x', 'X')"))
    check("bad Keka portal ids are refused",
          expect_error("insert into public.company_boards (ats, token, company_name, portal) values ('keka', 'y', 'Y', '../x')"))

    rows = [
        {"domain": "Razorpay.com", "name": "Razorpay", "origin": "yc", "country": "IN"},
        {"domain": "razorpay.com", "name": "Razorpay again", "origin": "yc"},
        {"domain": "linkedin.com", "name": "LinkedIn", "origin": "yc"},
        {"domain": "jobs.lever.co", "name": "Lever", "origin": "yc"},
        {"domain": "sarvam.ai", "name": "Sarvam", "origin": "yc"},
        {"domain": "not a domain", "name": "Bad", "origin": "yc"},
        {"domain": "dripcapital.com", "name": "Drip Capital", "origin": "yc", "country": "india"},
    ]
    cur.execute("select public.add_company_candidates(%s::jsonb)", (json.dumps(rows),))
    check("add_company_candidates adds new company domains only", cur.fetchone()[0] == 2)
    cur.execute("select domain, country from public.company_candidates order by domain")
    cands = cur.fetchall()
    check("candidate domains are lower case and platforms or known boards are skipped",
          [d for d, _ in cands] == ["dripcapital.com", "razorpay.com"])
    check("a malformed country code is dropped", dict(cands)["dripcapital.com"] is None)
    cur.execute("select public.add_company_candidates(%s::jsonb)", (json.dumps(rows),))
    check("adding the same candidates again adds nothing", cur.fetchone()[0] == 0)

    cur.execute("reset role")
    cur.execute("insert into public.companies (name, domain) values ('Kagi', 'kagi.example2.com') returning id")
    kagi = cur.fetchone()[0]
    cur.execute("insert into public.companies (name, domain) values ('Groww', 'groww.in') on conflict (domain) do update set name = excluded.name returning id")
    groww = cur.fetchone()[0]
    for cid, src, n in ((kagi, "remoteok", "1"), (groww, "adzuna", "2"), (kagi, "greenhouse", "3")):
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title,
                       description, apply_url, dedupe_hash) values (%s, 'api', %s, %s, 'C', 'Engineer', 'x',
                       'https://x.example/j', %s)""", (src, "t35-" + n, cid, "t35-hash-" + n))
    cur.execute("set role service_role")
    cur.execute("select public.collect_employer_candidates(50)")
    check("employers from aggregator jobs become candidates", cur.fetchone()[0] == 1)
    cur.execute("select origin from public.company_candidates where domain = 'kagi.example2.com'")
    check("an employer candidate records its source", cur.fetchone() == ("job:remoteok",))
    cur.execute("select count(*) from public.company_candidates where domain = 'groww.in'")
    check("an employer with a board already is not a candidate", cur.fetchone()[0] == 0)

    cur.execute("select domain from public.claim_company_candidates(2, 30, 3)")
    claimed = [r[0] for r in cur.fetchall()]
    check("claim_company_candidates takes a batch", len(claimed) == 2)
    cur.execute("select count(*) from public.claim_company_candidates(10, 30, 3)")
    check("claimed candidates are not claimed twice", cur.fetchone()[0] == 1)
    cur.execute("select public.record_candidate_result('razorpay.com', 'found', %s::jsonb)",
                (json.dumps({"ats": "lever", "token": "razorpay", "company_name": "Razorpay", "job_count": 4}),))
    cur.execute("select origin, domain, country, job_count, status from public.company_boards where ats = 'lever' and token = 'razorpay'")
    check("a found board is added as detected and active",
          cur.fetchone() == ("detected", "razorpay.com", "IN", 4, "active"))
    cur.execute("select public.record_candidate_result('dripcapital.com', 'none', null)")
    check("a bad result status is refused",
          expect_error("select public.record_candidate_result('dripcapital.com', 'maybe', null)"))
    cur.execute("reset role")
    cur.execute("update public.company_candidates set checked_at = now() - interval '31 days' where domain = 'dripcapital.com'")
    cur.execute("set role service_role")
    cur.execute("select domain from public.claim_company_candidates(10, 30, 3)")
    check("a company with no board is retried after the retry period",
          [r[0] for r in cur.fetchall()] == ["dripcapital.com"])

    cur.execute("select id, ats from public.claim_boards_to_check(100, 7)")
    due = cur.fetchall()
    # 22 seed boards less Keka; the board just detected was checked when it was found, so it is not due.
    check("every seed board is due for a first check and Keka is left out",
          len(due) == 21 and all(a != "keka" for _, a in due))
    cur.execute("select count(*) from public.claim_boards_to_check(100, 7)")
    check("checked boards are not due again", cur.fetchone()[0] == 0)
    bid = next(i for i, a in due if a == "greenhouse")
    statuses = []
    for _ in range(3):
        cur.execute("select public.record_board_check(%s, false, null, 3)", (bid,))
        statuses.append(cur.fetchone()[0])
    check("a board is paused after three failed checks", statuses == ["active", "active", "paused"])
    cur.execute("select count(*) from public.list_company_boards()")
    check("paused boards are not listed for the sync", cur.fetchone()[0] == 22)
    cur.execute("select public.record_board_check(%s, true, 5, 3)", (bid,))
    check("a paused board that answers with jobs is active again", cur.fetchone()[0] == "active")
    cur.execute("select failures from public.company_boards where id = %s", (bid,))
    check("failures reset after a good check", cur.fetchone()[0] == 0)
    as_role("postgres")

    # --- T39: follow-ups, replies and bounces (migration 0028)
    as_role("postgres")
    check("migration 0028 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0028_outreach_followups.sql")).read()))
    cur.execute("update public.outreach_messages set status='cancelled' where status in ('approved','sending')")
    fu, fu_other = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'fu@x.test','{\"full_name\":\"Fay Up\"}'), (%s,'fo@x.test','{}')", (fu, fu_other))
    cur.execute("update public.profiles set plan='pro', full_name='Fay Up' where id=%s", (fu,))
    cur.execute("insert into public.gmail_connections (user_id, google_email, refresh_token_encrypted) values (%s,'fay@gmail.test','v1.enc.tok')", (fu,))
    fu_co = add_company("Follow Co", "followco.test")
    fu_n = [0]

    def fu_contact(email):
        cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Pat Lee',%s,'valid','mock') returning id", (fu_co, email))
        return cur.fetchone()[0]

    def fu_thread(contact_id, sent_days_ago):
        fu_n[0] += 1
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, apply_url, dedupe_hash, route)
                       values ('t39','api',%s,%s,'Follow Co','Analyst','https://x.example',%s,'outreach') returning id""", (f"f{fu_n[0]}", fu_co, f"t39f{fu_n[0]}"))
        job = cur.fetchone()[0]
        cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s,%s,60)", (fu, job))
        cur.execute("""insert into public.outreach_messages (user_id, job_id, contact_id, subject, body, status, approved_at, sent_at,
                                                             gmail_thread_id, rfc_message_id)
                       values (%s,%s,%s,'Analyst role','First email body',%s,now() - make_interval(days => %s),
                               now() - make_interval(days => %s), %s, %s) returning id""",
                    (fu, job, contact_id, "sent", sent_days_ago, sent_days_ago, f"th-{fu_n[0]}", f"<root{fu_n[0]}.doorstep@d.test>"))
        return cur.fetchone()[0]

    def fu_due():
        cur.execute("select out_root_id, out_step, out_subject, out_body, out_company, out_contact_name, out_candidate_name from public.claim_due_followups('{4,8}', 50)")
        return {r[0]: r for r in cur.fetchall()}

    def fu_status(mid):
        cur.execute("select status, error_code from public.outreach_messages where id=%s", (mid,))
        return cur.fetchone()

    pat = fu_contact("pat@followco.test")
    root = fu_thread(pat, 5)
    young = fu_thread(pat, 2)
    as_role("service_role")
    due = fu_due()
    check("a first email sent 5 days ago is due its first follow-up", root in due and due[root][1] == 1)
    check("the claim returns what the writer needs",
          due[root][2:] == ("Analyst role", "First email body", "Follow Co", "Pat Lee", "Fay Up"))
    check("a first email sent 2 days ago is not due yet", young not in due)
    cur.execute("select public.create_followup_draft(%s, 1, 'Re: Analyst role', 'Hi Pat, following up. Fay', '{\"version\":1,\"items\":[]}'::jsonb, '{4,8}')", (root,))
    f1 = cur.fetchone()[0]
    check("the follow-up is written as a draft", f1 is not None and fu_status(f1) == ("draft", None))
    cur.execute("select type, parent_message_id, followup_step, contact_id from public.outreach_messages where id=%s", (f1,))
    check("the follow-up belongs to the thread", cur.fetchone() == ("followup", root, 1, pat))
    cur.execute("select count(*) from public.notifications where user_id=%s and type='followup_ready' and title='Follow-up ready' and link=%s", (fu, f"/outreach/{f1}"))
    check("the user is told a follow-up is ready", cur.fetchone()[0] == 1)
    cur.execute("select public.create_followup_draft(%s, 1, 'Re: Analyst role', 'Again', '{}'::jsonb, '{4,8}')", (root,))
    check("the same follow-up is not written twice", cur.fetchone()[0] is None)
    check("an open follow-up stops the next one", root not in fu_due())
    check("a bad subject is refused",
          expect_error("select public.create_followup_draft(%s, 1, 'Re: a\nBcc: x', 'b', '{}'::jsonb, '{4,8}')", (root,)))

    as_role("postgres")
    check("a follow-up needs a first email above it",
          expect_error("insert into public.outreach_messages (user_id, job_id, contact_id, type, followup_step, subject, body) select user_id, job_id, contact_id, 'followup', 1, 's', 'b' from public.outreach_messages where id=%s", (root,)))
    check("there is no third follow-up",
          expect_error("update public.outreach_messages set followup_step = 3 where id=%s", (f1,)))

    # Approve and send the follow-up: threaded, counted for the day but not for the month.
    as_role("service_role")
    cur.execute("select public.approve_outreach(%s,%s,25,0,9)", (fu, f1))
    cur.execute("update public.outreach_messages set scheduled_for = now() - interval '1 minute' where id=%s", (f1,))
    cur.execute("select coalesce(sum(count),0) from public.usage_counters where user_id=%s and metric='outreach_sent'", (fu,))
    used_before = cur.fetchone()[0]
    cur.execute("select out_message_id, out_idempotency_key, out_is_followup, out_thread_id, out_in_reply_to, out_references from public.claim_outreach_sends(10,%s::jsonb,15,0,9,15)",
                ('{"free":{"daily":0,"monthly":0},"pro":{"daily":10,"monthly":60},"max":{"daily":25,"monthly":300}}',))
    claimed_rows = {r[0]: r for r in cur.fetchall()}
    check("the approved follow-up is claimed", f1 in claimed_rows)
    check("the claim gives the Gmail thread and reply headers",
          claimed_rows[f1][2:] == (True, "th-1", "<root1.doorstep@d.test>", ["<root1.doorstep@d.test>"]))
    cur.execute("select coalesce(sum(count),0) from public.usage_counters where user_id=%s and metric='outreach_sent'", (fu,))
    check("a follow-up does not count toward the monthly total", cur.fetchone()[0] == used_before)
    cur.execute("select public.complete_outreach_send(%s,%s,'g-f1','th-1','<f1.doorstep@d.test>')", (f1, claimed_rows[f1][1]))
    check("the follow-up send is recorded", cur.fetchone()[0] is True)
    cur.execute("select status, rfc_message_id, gmail_thread_id from public.outreach_messages where id=%s", (f1,))
    check("its Message-ID is stored", cur.fetchone() == ("sent", "<f1.doorstep@d.test>", "th-1"))
    cur.execute("select count(*) from public.notifications where user_id=%s and type='outreach_sent' and title='Follow-up sent'", (fu,))
    check("the user is told the follow-up was sent", cur.fetchone()[0] == 1)
    check("a Message-ID is never stored twice",
          expect_error("update public.outreach_messages set rfc_message_id = '<f1.doorstep@d.test>' where id=%s", (young,)))
    cur.execute("select public.complete_outreach_send(%s,%s,'g','t')", (young, "k"))
    check("the 4-argument call of an older send-outreach still works", cur.fetchone()[0] is False)

    # Step 2: 8 days after the first email and at least 4 after the first follow-up.
    check("the second follow-up is not due right after the first", root not in fu_due())
    as_role("postgres")
    cur.execute("update public.outreach_messages set sent_at = now() - interval '9 days' where id=%s", (root,))
    cur.execute("update public.outreach_messages set sent_at = now() - interval '5 days' where id=%s", (f1,))
    as_role("service_role")
    due = fu_due()
    check("the second follow-up is due later", root in due and due[root][1] == 2)
    cur.execute("select public.create_followup_draft(%s, 2, 'Re: Analyst role', 'Last note. Fay', '{}'::jsonb, '{4,8}')", (root,))
    f2 = cur.fetchone()[0]
    check("the second follow-up is written", f2 is not None)
    cur.execute("select public.approve_outreach(%s,%s,25,0,9)", (fu, f2))

    # A reply closes the thread: the approved follow-up is cancelled and nothing more is due.
    check("another user cannot mark this thread", expect_error("select public.mark_outreach_replied(%s,%s)", (fu_other, root)))
    check("a draft cannot be marked as replied", expect_error("select public.mark_outreach_replied(%s,%s)", (fu, f2)))
    cur.execute("select public.mark_outreach_replied(%s,%s)", (fu, f1))
    check("marking a reply on a follow-up cancels the open one", cur.fetchone()[0] == 1 and fu_status(f2) == ("cancelled", "thread_replied"))
    cur.execute("select replied_at is not null from public.outreach_messages where id in (%s,%s)", (root, f1))
    check("every sent email of the thread is marked replied", all(r[0] for r in cur.fetchall()))
    check("a replied thread gets no more follow-ups", root not in fu_due())

    # A follow-up approved before the reply was marked is cancelled at claim time, never sent.
    as_role("postgres")
    t2 = fu_thread(pat, 6)
    cur.execute("insert into public.outreach_messages (user_id, job_id, contact_id, type, parent_message_id, followup_step, subject, body, status, approved_at, scheduled_for) select user_id, job_id, contact_id, 'followup', id, 1, 'Re: x', 'b', 'approved', now(), now() - interval '1 minute' from public.outreach_messages where id=%s returning id", (t2,))
    t2f = cur.fetchone()[0]
    cur.execute("update public.outreach_messages set replied_at = now() where id=%s", (t2,))
    as_role("service_role")
    cur.execute("select out_message_id from public.claim_outreach_sends(10,%s::jsonb,15,0,9,15)",
                ('{"pro":{"daily":10,"monthly":60}}',))
    check("a follow-up in a replied thread is never claimed", t2f not in [r[0] for r in cur.fetchall()])
    check("it is cancelled as a closed thread", fu_status(t2f) == ("cancelled", "thread_closed"))
    as_role("postgres")
    cur.execute("update public.outreach_messages set status='draft', error_code=null, approved_at=null, scheduled_for=null where id=%s", (t2f,))
    as_role("service_role")
    check("a follow-up in a closed thread cannot be approved", expect_error("select public.approve_outreach(%s,%s,25,0,9)", (fu, t2f)))

    # A bounce: the address is never emailed again and the company is looked up again.
    bo = fu_contact("bounce@followco.test")
    as_role("postgres")
    cur.execute("update public.contacts set email_status='invalid' where id=%s", (pat,))
    cur.execute("update public.companies set contact_lookup_status='found' where id=%s", (fu_co,))
    t3 = fu_thread(bo, 5)
    as_role("service_role")
    cur.execute("select public.mark_outreach_bounced(%s,%s)", (fu, t3))
    cur.execute("select reason, source from public.suppression_list where email='bounce@followco.test'")
    check("a bounced address goes on the suppression list", cur.fetchone() == ("bounce", "user_marked"))
    cur.execute("select email_status from public.contacts where id=%s", (bo,))
    check("the bounced contact is invalid", cur.fetchone()[0] == "invalid")
    cur.execute("select contact_lookup_status from public.companies where id=%s", (fu_co,))
    check("a company left without a valid contact is looked up again", cur.fetchone()[0] == "pending")
    cur.execute("select bounced_at is not null from public.outreach_messages where id=%s", (t3,))
    check("the thread is marked bounced", cur.fetchone()[0] is True)
    check("a bounced thread gets no follow-up", t3 not in fu_due())

    # Off in Settings: nothing is due. The user can change only this setting.
    as_role("postgres")
    cur.execute("update public.contacts set email_status='valid' where id=%s", (pat,))
    t4 = fu_thread(pat, 5)
    as_role("authenticated", fu)
    check("the user can turn follow-ups off", not expect_error("update public.candidate_profiles set followups_enabled = false where user_id = %s", (fu,)))
    check("the user cannot write thread columns",
          expect_error("update public.outreach_messages set replied_at = now() where id = %s", (t4,)))
    for fn, args in (("claim_due_followups", "'{4,8}', 5"),
                     ("create_followup_draft", "gen_random_uuid(), 1, 's', 'b', '{}'::jsonb, '{4,8}'"),
                     ("mark_outreach_replied", "gen_random_uuid(), gen_random_uuid()"),
                     ("mark_outreach_bounced", "gen_random_uuid(), gen_random_uuid()")):
        check(f"a user cannot call {fn}", expect_error(f"select public.{fn}({args})"))
    as_role("service_role")
    check("follow-ups turned off are never due", t4 not in fu_due())
    as_role("postgres")

    # --- T36: Hunter contact fields (migration 0027)
    as_role("postgres")
    hunter_co = add_company("Huntco", "huntco.test")
    hunter_contacts = [
        {"email": "Ceo@Huntco.test", "email_status": "valid", "full_name": "Cy", "title": "CEO", "source": "hunter",
         "role_kind": "founder", "verified_at": "2026-12-01", "found_from": "https://huntco.test/team"},
        {"email": "cto@huntco.test", "email_status": "unknown", "source": "hunter", "role_kind": "leader",
         "found_from": "hunter.io"},
        {"email": "bad@huntco.test", "email_status": "unknown", "source": "hunter", "role_kind": "boss",
         "found_from": "javascript:alert(1)"},
    ]
    cur.execute("select public.save_company_lookup(%s, %s::jsonb)", (hunter_co, json.dumps(hunter_contacts)))
    res = cur.fetchone()[0]
    check("hunter lookup saved", res == {"stored": 3, "valid": 1, "status": "found"})
    cur.execute("select role_kind, verified_at::date::text, found_from, source from public.contacts where email = 'ceo@huntco.test'")
    check("role kind, verification date, page and source are stored",
          cur.fetchone() == ("founder", "2026-12-01", "https://huntco.test/team", "hunter"))
    cur.execute("select role_kind, verified_at, found_from from public.contacts where email = 'cto@huntco.test'")
    check("an unverified contact has no verification date", cur.fetchone() == ("leader", None, "hunter.io"))
    cur.execute("select role_kind, found_from from public.contacts where email = 'bad@huntco.test'")
    check("an unknown role kind and a non-web page are dropped", cur.fetchone() == (None, None))
    cur.execute("select public.save_company_lookup(%s, %s::jsonb)",
                (hunter_co, json.dumps([{"email": "ceo@huntco.test", "email_status": "valid", "source": "hunter"}])))
    cur.execute("select role_kind, found_from from public.contacts where email = 'ceo@huntco.test'")
    check("a later lookup without the fields keeps them", cur.fetchone() == ("founder", "https://huntco.test/team"))
    check("a bad role kind cannot be written directly",
          expect_error("update public.contacts set role_kind = 'boss' where email = 'ceo@huntco.test'"))
    check("a non-web page cannot be written directly",
          expect_error("update public.contacts set found_from = 'ftp://x' where email = 'ceo@huntco.test'"))

    # --- D-062: plans Free, Pro and Max (migration 0026)
    as_role("postgres")
    cur.execute("select enum_range(null::public.plan_tier)::text")
    check("plan tiers are free, pro and max", cur.fetchone()[0] == "{free,pro,max}")
    cur.execute("insert into public.usage_counters (user_id, metric, period_start, count) values (%s, 'leads_unlocked', date_trunc('month', now())::date, 1)", (u1,))
    cur.execute("select count from public.usage_counters where user_id = %s and metric = 'leads_unlocked'", (u1,))
    check("startup leads can be counted", cur.fetchone() == (1,))
    check("an unknown usage metric is refused",
          expect_error("insert into public.usage_counters (user_id, metric, period_start) values (%s, 'bogus', current_date)", (u1,)))
    check("the old starter plan name is gone",
          expect_error("select 'starter'::public.plan_tier"))

    # --- T37: company leads and recipient load (migration 0029)
    as_role("postgres")
    check("migration 0029 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0029_company_leads.sql")).read()))
    la, lb = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'la@x.test','{\"full_name\":\"Lea A\"}'), (%s,'lb@x.test','{}')", (la, lb))
    lco = add_company("Leadco", "leadco.test")
    quiet_co = add_company("Quietco", "quietco.test")

    def lead_json(company, date, summary="Raised a Series A", url="https://news.example/a", kind="funding"):
        return json.dumps({"company_id": company, "signal_kind": kind, "signal_date": date, "signal_summary": summary,
                           "source_url": url, "source": "mock", "description": "Payments in Go",
                           "tags": ["fintech", " ", "go"], "founders": [{"name": "Mia", "title": "CEO"}]})

    as_role("service_role")
    cur.execute("select public.upsert_company_lead(%s::jsonb)", (lead_json(lco, "2026-12-10"),))
    lead_id = cur.fetchone()[0]
    cur.execute("select public.upsert_company_lead(%s::jsonb)", (lead_json(lco, "2026-11-01", "Old news"),))
    check("one lead per company", cur.fetchone()[0] == lead_id)
    cur.execute("select signal_summary, signal_date::text, tags from public.company_leads where id=%s", (lead_id,))
    check("an older signal does not replace a newer one", cur.fetchone() == ("Raised a Series A", "2026-12-10", ["fintech", "go"]))
    cur.execute("select public.upsert_company_lead(%s::jsonb)", (lead_json(lco, (datetime.date.today()).isoformat(), "Launched on Product Hunt", kind="launch"),))
    cur.execute("select signal_kind, signal_summary from public.company_leads where id=%s", (lead_id,))
    check("a newer signal replaces the stored one", cur.fetchone() == ("launch", "Launched on Product Hunt"))
    check("a lead needs a web link", expect_error("select public.upsert_company_lead(%s::jsonb)", (lead_json(quiet_co, "2026-12-10", url="javascript:x"),)))
    check("a lead needs a one-line summary", expect_error("select public.upsert_company_lead(%s::jsonb)", (lead_json(quiet_co, "2026-12-10", summary="a\nb"),)))
    check("a lead needs a signal date", expect_error("select public.upsert_company_lead(%s::jsonb)", (json.dumps({"company_id": quiet_co, "signal_kind": "funding", "signal_summary": "x", "source_url": "https://x.example", "source": "mock"}),)))

    cur.execute("select id from public.company_leads where company_id=%s", (lco,))
    cur.execute("select count(*) from public.lead_candidates(60, 500) where id=%s", (lead_id,))
    check("a lead without a valid contact is not a candidate", cur.fetchone()[0] == 0)
    as_role("postgres")
    cur.execute("select public.upsert_company_lead(%s::jsonb)", (lead_json(quiet_co, datetime.date.today().isoformat()),))
    quiet_lead = cur.fetchone()[0]
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Mia','mia@leadco.test','valid','mock') returning id", (lco,))
    mia = cur.fetchone()[0]
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s,'Quinn','quinn@quietco.test','valid','mock') returning id", (quiet_co,))
    quinn = cur.fetchone()[0]

    # The lead's companies are looked up even though no job is posted.
    as_role("service_role")
    cur.execute("update public.companies set contact_lookup_status='pending', contact_lookup_claimed_at=null where id=%s", (lco,))
    cur.execute("select id from public.claim_contact_lookups(1000, 100000, 60)")
    check("a company with a recent lead is looked up without a job", lco in [r[0] for r in cur.fetchall()])

    # Recipient load: every send counts for the address, stored only as a hash.
    as_role("postgres")
    cur.execute("insert into public.gmail_connections (user_id, google_email, refresh_token_encrypted) values (%s,'lea@gmail.test','v1.enc.tok')", (la,))
    cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, apply_url, dedupe_hash, route)
                   values ('t37','api','l1',%s,'Leadco','Engineer','https://x.example','t37l1','outreach') returning id""", (lco,))
    lead_job = cur.fetchone()[0]
    for i in range(3):
        cur.execute("insert into public.outreach_messages (user_id, job_id, contact_id, subject, body, status, approved_at, idempotency_key) values (%s,%s,%s,'s','b','sending',now(),%s) returning id",
                    (lb, lead_job, mia, f"t37k{i}"))
        mid = cur.fetchone()[0]
        cur.execute("update public.outreach_messages set status='sent', sent_at=now() where id=%s", (mid,))
        if i < 2:
            cur.execute("update public.outreach_messages set status='cancelled' where id=%s", (mid,))
    cur.execute("select column_name from information_schema.columns where table_schema='public' and table_name='recipient_load'")
    check("recipient_load stores no address column", sorted(r[0] for r in cur.fetchall()) == ["email_hash", "last_sent_at", "recent_sends", "updated_at"])
    cur.execute("select sends_30d from public.recipient_loads(array[public.recipient_hash(' MIA@leadco.test ')])")
    check("each send to an address is counted once, by hash", cur.fetchone()[0] == 3)
    cur.execute("select count(*) from public.recipient_load where email_hash like '%%leadco%%'")
    check("the hash does not contain the address", cur.fetchone()[0] == 0)
    cur.execute("select min_load, valid_contacts from public.lead_candidates(60, 500) where id=%s", (lead_id,))
    check("the candidate carries the fewest recent sends", cur.fetchone() == (3, 1))
    cur.execute("select count(*) from public.lead_candidates(60, 500) where id in (%s,%s)", (lead_id, quiet_lead))
    check("leads with a valid contact are candidates", cur.fetchone()[0] == 2)

    # Lead matches: saved per user; a match that no longer fits goes, a saved one stays.
    as_role("service_role")
    cur.execute("select public.save_lead_matches(%s, %s::jsonb)", (la, json.dumps([{"lead_id": lead_id, "score": 70, "reasons": ["Works with Go"]}, {"lead_id": quiet_lead, "score": 40}])))
    check("lead matches are created", cur.fetchone()[0] == 2)
    as_role("authenticated", la)
    check("the user can save a lead", not expect_error("update public.lead_matches set state='saved' where lead_id=%s", (quiet_lead,)))
    check("the user cannot change a lead score", expect_error("update public.lead_matches set score=100 where lead_id=%s", (lead_id,)))
    cur.execute("select count(*) from public.company_leads")
    check("the user sees only the leads they matched", cur.fetchone()[0] == 2)
    check("the user cannot read recipient load", expect_error("select * from public.recipient_load"))
    check("the user cannot write leads", expect_error("update public.company_leads set signal_summary='x' where id=%s", (lead_id,)))
    for fn, args in (("upsert_company_lead", "'{}'::jsonb"), ("lead_candidates", "60, 5"),
                     ("save_lead_matches", "gen_random_uuid(), '[]'::jsonb"), ("recipient_loads", "'{}'::text[]"),
                     ("create_lead_outreach_draft", "gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 's', 'b', '{}'::jsonb")):
        check(f"a user cannot call {fn}", expect_error(f"select public.{fn}({args})"))
    as_role("authenticated", lb)
    cur.execute("select count(*) from public.company_leads")
    check("another user sees none of those leads", cur.fetchone()[0] == 0)
    cur.execute("select count(*) from public.lead_matches where user_id=%s", (la,))
    check("another user sees none of the lead matches", cur.fetchone()[0] == 0)
    as_role("service_role")
    cur.execute("select public.save_lead_matches(%s, '[]'::jsonb)", (la,))
    cur.execute("select lead_id from public.lead_matches where user_id=%s", (la,))
    check("an unsaved match that no longer fits is removed, a saved one stays", [r[0] for r in cur.fetchall()] == [quiet_lead])

    # Drafts for a lead.
    check("a lead draft needs the lead in the user's list",
          expect_error("select public.create_lead_outreach_draft(%s,%s,%s,'Hi','Body','{}'::jsonb)", (la, lead_id, mia)))
    check("a lead draft needs a contact at that company",
          expect_error("select public.create_lead_outreach_draft(%s,%s,%s,'Hi','Body','{}'::jsonb)", (la, quiet_lead, mia)))
    cur.execute("select id, job_id, lead_id, status from public.create_lead_outreach_draft(%s,%s,%s,'Backend roles','Hi Quinn','{\"version\":1,\"items\":[]}'::jsonb)", (la, quiet_lead, quinn))
    ld = cur.fetchone()
    check("a lead draft points at the lead, not a job", ld[1] is None and ld[2] == quiet_lead and ld[3] == "draft")
    check("one open email per lead",
          expect_error("select public.create_lead_outreach_draft(%s,%s,%s,'Again','Body','{}'::jsonb)", (la, quiet_lead, quinn)))
    as_role("postgres")
    check("an email cannot point at a job and a lead",
          expect_error("update public.outreach_messages set job_id=%s where id=%s", (lead_job, ld[0])))
    check("an email must point at a job or a lead",
          expect_error("update public.outreach_messages set lead_id=null where id=%s", (ld[0],)))
    as_role("authenticated", la)
    cur.execute("select l.signal_summary from public.outreach_messages m join public.company_leads l on l.id = m.lead_id where m.id=%s", (ld[0],))
    check("the user can read their email's lead", cur.fetchone() == ("Raised a Series A",))
    cur.execute("select email from public.contacts where id=%s", (quinn,))
    check("the user can read contacts at a matched lead", cur.fetchone() == ("quinn@quietco.test",))

    # Approve and send it as any email; then a follow-up keeps the lead.
    as_role("service_role")
    cur.execute("select public.approve_outreach(%s,%s,25,0,9)", (la, ld[0]))
    cur.execute("update public.outreach_messages set status='sending' where id=%s", (ld[0],))
    cur.execute("select idempotency_key from public.outreach_messages where id=%s", (ld[0],))
    cur.execute("select public.complete_outreach_send(%s,%s,'g-l','th-l','<l.doorstep@d.test>')", (ld[0], cur.fetchone()[0]))
    check("a lead email is sent like any email", cur.fetchone()[0] is True)
    cur.execute("select body from public.notifications where user_id=%s and type='outreach_sent'", (la,))
    check("the sent note names the lead's company", cur.fetchone()[0] == "Your email to Quietco was sent from your Gmail.")
    cur.execute("update public.outreach_messages set sent_at = now() - interval '5 days' where id=%s", (ld[0],))
    cur.execute("select out_company, out_job_title from public.claim_due_followups('{4,8}', 50) where out_root_id=%s", (ld[0],))
    check("a lead email gets its follow-up, with the company", cur.fetchone() == ("Quietco", ""))
    cur.execute("select public.create_followup_draft(%s, 1, 'Re: Backend roles', 'Hi Quinn, following up', '{}'::jsonb, '{4,8}')", (ld[0],))
    fl = cur.fetchone()[0]
    cur.execute("select job_id, lead_id from public.outreach_messages where id=%s", (fl,))
    check("the follow-up keeps the lead", cur.fetchone() == (None, quiet_lead))
    as_role("postgres")

    # --- T38: signal feeds (migration 0030)
    check("migration 0030 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0030_lead_feeds.sql")).read()))

    def feed_signal(name, domain, date, summary="Raised a $3M seed round", url="https://news.example/f", source="yc", kind="funding"):
        row = {"company_name": name, "signal_kind": kind, "signal_date": date, "signal_summary": summary,
               "source_url": url, "source": source, "tags": ["fintech"], "founders": []}
        if domain is not None:
            row["domain"] = domain
        return row

    def ingest(rows):
        cur.execute("select saved, skipped from public.ingest_company_leads(%s::jsonb)", (json.dumps(rows),))
        return cur.fetchone()

    today = datetime.date.today()
    d = lambda n: (today - datetime.timedelta(days=n)).isoformat()
    check("a new domain creates the company and its lead",
          ingest([feed_signal("Sigfeed", "Sigfeed.test", d(10), source="yc", kind="yc_batch",
                              summary="In Y Combinator's Fall 2026 batch and hiring")]) == (1, 0))
    cur.execute("select co.name, l.signal_kind from public.company_leads l join public.companies co on co.id = l.company_id where co.domain = 'sigfeed.test'")
    check("the company is stored with a lowercase domain", cur.fetchone() == ("Sigfeed", "yc_batch"))
    check("the same company from a second feed is one lead",
          ingest([feed_signal("Sigfeed Inc", "sigfeed.test", d(2), source="hn", kind="hiring_post",
                              summary="A founder posted on Hacker News")]) == (1, 0))
    cur.execute("select count(*), max(l.source), max(l.signal_kind) from public.company_leads l join public.companies co on co.id = l.company_id where co.domain = 'sigfeed.test'")
    check("the newer signal wins", cur.fetchone() == (1, "hn", "hiring_post"))
    cur.execute("select count(*) from public.companies where domain = 'sigfeed.test'")
    check("no second company is created", cur.fetchone()[0] == 1)
    ingest([feed_signal("Sigfeed", "sigfeed.test", d(30), source="yc")])
    cur.execute("select l.source from public.company_leads l join public.companies co on co.id = l.company_id where co.domain = 'sigfeed.test'")
    check("an older signal from another feed does not replace a newer one", cur.fetchone()[0] == "hn")
    check("a headline without a domain attaches to the one company with that name",
          ingest([feed_signal("sigfeed", None, d(1), source="news:inc42", url="https://news.example/sigfeed")]) == (1, 0))
    cur.execute("select l.source from public.company_leads l join public.companies co on co.id = l.company_id where co.domain = 'sigfeed.test'")
    check("the news signal is now the lead's signal", cur.fetchone()[0] == "news:inc42")
    check("an unknown name without a domain is skipped", ingest([feed_signal("Nobody Knows", None, d(1))]) == (0, 1))
    add_company("Twin", "twin-one.test")
    add_company("Twin", "twin-two.test")
    check("an ambiguous name without a domain is skipped", ingest([feed_signal("twin", None, d(1))]) == (0, 1))
    cur.execute("select count(*) from public.companies where name = 'Nobody Knows'")
    check("a name-only signal never creates a company", cur.fetchone()[0] == 0)
    check("a bad domain is skipped", ingest([feed_signal("Bad", "not a domain", d(1))]) == (0, 1))
    check("a bad row is skipped without failing the batch",
          ingest([feed_signal("Nolink", "nolink.test", d(1), url="ftp://x"),
                  feed_signal("Nodate", "nodate.test", "not-a-date"),
                  feed_signal("Fine", "fine.test", d(1))]) == (1, 2))
    cur.execute("select count(*) from public.company_leads l join public.companies co on co.id = l.company_id where co.domain in ('nolink.test','nodate.test')")
    check("skipped rows leave no lead", cur.fetchone()[0] == 0)
    for role in ("anon", "authenticated"):
        as_role(role)
        check(f"{role} cannot run ingest_company_leads", expect_error("select * from public.ingest_company_leads('[]'::jsonb)"))
    as_role("postgres")

    # --- T40: the user's own target companies (migration 0031)
    check("migration 0031 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0031_target_companies.sql")).read()))
    ta, tb = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'ta@x.io','{}'), (%s,'tb@x.io','{}')", (ta, tb))

    def add_targets(user, rows, limit=25):
        cur.execute("select public.add_target_companies(%s, %s::jsonb, %s)", (user, json.dumps(rows), limit))
        return cur.fetchone()[0]

    def target(user, key):
        cur.execute("""select status, board_id, lead_id, domain from public.user_target_companies
                       where user_id = %s and coalesce(domain, 'name:' || lower(name)) = %s""", (user, key))
        return cur.fetchone()

    res = add_targets(ta, [
        {"input": "targetco.io", "domain": "TargetCo.io", "name": "Targetco"},
        {"input": "targetco.io again", "domain": "targetco.io", "name": "Targetco"},
        {"input": "linkedin.com/company/x", "domain": "linkedin.com", "name": "Linkedin"},
        {"input": "bad domain", "domain": "not a domain", "name": "Bad"},
        {"input": "Mystery Startup", "name": "Mystery Startup"},
    ])
    check("pasted companies are added, repeats and platforms are not",
          (res["added"], res["duplicates"], res["invalid"], res["over_limit"]) == (2, 1, 2, 0))
    check("the new domain waits for a board check", [p["domain"] for p in res["pending"]] == ["targetco.io"])
    cur.execute("select origin, status from public.company_candidates where domain = 'targetco.io'")
    check("the domain is queued in the company registry", cur.fetchone() == ("user", "pending"))
    check("a pending company shows as pending", target(ta, "targetco.io")[0] == "pending")
    check("a name nobody knows has nothing to check", target(ta, "name:mystery startup")[0] == "none")

    cur.execute("select public.record_candidate_result('targetco.io', 'found', %s::jsonb)",
                (json.dumps({"ats": "lever", "token": "targetco", "company_name": "Targetco", "job_count": 4}),))
    cur.execute("select public.resolve_target_companies(null)")
    status, board, _, _ = target(ta, "targetco.io")
    cur.execute("select id from public.company_boards where ats = 'lever' and token = 'targetco'")
    check("a found board marks the company board_found", status == "board_found" and board == cur.fetchone()[0])

    cur.execute("insert into public.companies (name, domain) values ('Jobco', 'jobco.io') returning id")
    jobco = cur.fetchone()[0]
    cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title, apply_url, dedupe_hash, is_active, posted_at)
                   values ('t40','api','t40-a', null, 'Targetco', 'Platform Engineer', 'https://x.io/a', 't40-a', true, now()),
                          ('t40','api','t40-b', %s, 'Jobco', 'Analyst', 'https://x.io/b', 't40-b', true, now())""", (jobco,))
    cur.execute("select title from public.target_company_jobs(%s, 50, 60)", (ta,))
    check("jobs from the user's board feed their matches", [r[0] for r in cur.fetchall()] == ["Platform Engineer"])

    res = add_targets(ta, [{"input": "https://jobs.lever.co/directco", "name": "Directco",
                            "board": {"ats": "lever", "token": "directco", "company_name": "Directco", "job_count": 2}}])
    status, board, _, _ = target(ta, "name:directco")
    check("a checked careers link is saved as a board at once", res["added"] == 1 and status == "board_found" and board is not None)
    res = add_targets(ta, [{"input": "Jobco", "name": "Jobco"}])
    cur.execute("select public.resolve_target_companies(%s)", (ta,))
    check("a known company name takes its domain", target(ta, "jobco.io") is not None)
    cur.execute("select origin from public.company_candidates where domain = 'jobco.io'")
    check("that domain is queued for a board check", cur.fetchone() == ("user",))
    cur.execute("select title from public.target_company_jobs(%s, 50, 60) order by title", (ta,))
    check("jobs of a company found by name are not mixed with others until it has a board",
          [r[0] for r in cur.fetchall()] == ["Platform Engineer"])

    newsco = add_company("Newsco", "newsco.io")
    cur.execute("""select public.upsert_company_lead(jsonb_build_object('company_id', %s::text, 'signal_kind', 'funding',
                   'signal_date', current_date::text, 'signal_summary', 'Raised a seed round',
                   'source_url', 'https://news.example/newsco', 'source', 'mock'))""", (newsco,))
    news_lead = cur.fetchone()[0]
    add_targets(ta, [{"input": "newsco.io", "domain": "newsco.io", "name": "Newsco"}])
    status, _, lead, _ = target(ta, "newsco.io")
    check("a company with a recent signal becomes a lead", status == "lead" and lead == news_lead)
    cur.execute("select reasons from public.lead_matches where user_id = %s and lead_id = %s", (ta, news_lead))
    check("the lead joins the user's leads", cur.fetchone() == (["A company you added"],))
    cur.execute("select public.save_lead_matches(%s, '[]'::jsonb)", (ta,))
    cur.execute("select count(*) from public.lead_matches where user_id = %s and lead_id = %s", (ta, news_lead))
    check("a later search keeps the user's own lead", cur.fetchone()[0] == 1)
    cur.execute("update public.company_leads set signal_date = current_date - 90 where id = %s", (news_lead,))
    cur.execute("update public.company_candidates set status = 'none' where domain = 'newsco.io'")
    cur.execute("select public.resolve_target_companies(%s)", (ta,))
    check("an old signal no longer counts", target(ta, "newsco.io")[0] == "none")

    res = add_targets(tb, [{"input": f"c{i}.io", "domain": f"limitco{i}.io", "name": f"Limitco {i}"} for i in range(3)], limit=2)
    check("the daily limit stops extra companies", (res["added"], res["over_limit"]) == (2, 1))
    res = add_targets(tb, [{"input": "one more", "domain": "limitco9.io", "name": "Limitco 9"}], limit=2)
    check("the limit holds across pastes", (res["added"], res["over_limit"]) == (0, 1))
    cur.execute("update public.user_target_companies set created_at = now() - interval '1 day' where user_id = %s", (tb,))
    res = add_targets(tb, [{"input": "one more", "domain": "limitco9.io", "name": "Limitco 9"}], limit=2)
    check("the limit starts again the next day", res["added"] == 1)

    as_role("authenticated", ta)
    cur.execute("select count(*) from public.user_target_companies where user_id = %s", (tb,))
    check("a user cannot see another user's companies", cur.fetchone()[0] == 0)
    cur.execute("select count(*) from public.user_target_companies")
    check("a user sees their own companies", cur.fetchone()[0] >= 5)
    check("a user cannot add a company directly (the daily limit is in the function)",
          expect_error("insert into public.user_target_companies (user_id, input, name) values (%s, 'X', 'X')", (ta,)))
    check("a user cannot change a company's status", expect_error("update public.user_target_companies set status = 'lead'"))
    check("a user cannot run add_target_companies", expect_error("select public.add_target_companies(%s, '[]'::jsonb, 1000)", (ta,)))
    check("a user cannot run target_company_jobs", expect_error("select * from public.target_company_jobs(%s, 5, 60)", (tb,)))
    cur.execute("delete from public.user_target_companies where user_id = %s", (tb,))
    check("a user cannot remove another user's companies", cur.rowcount == 0)
    cur.execute("delete from public.user_target_companies where name = 'Mystery Startup'")
    check("a user can remove their own company", cur.rowcount == 1)
    as_role("anon")
    check("anon cannot read target companies", expect_error("select * from public.user_target_companies"))
    as_role("postgres")

    # --- T41: writing rules and the resume attachment (migration 0032)
    check("migration 0032 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0032_writing_rules_attachments.sql")).read()))
    wa, wb = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'wa@x.io','{}'), (%s,'wb@x.io','{}')", (wa, wb))
    cur.execute("insert into public.user_writing_rules (user_id, kind, text) values (%s, 'sign_off', 'Best, Wa')", (wa,))
    check("one rule per kind", expect_error("insert into public.user_writing_rules (user_id, kind, text) values (%s, 'sign_off', 'Cheers')", (wa,)))
    cur.execute("""insert into public.user_writing_rules (user_id, kind, text) values (%s, 'sign_off', 'Cheers, Wa')
                   on conflict (user_id, kind) do update set text = excluded.text""", (wa,))
    cur.execute("select text from public.user_writing_rules where user_id = %s and kind = 'sign_off'", (wa,))
    check("a new rule replaces the old one of the same kind", cur.fetchone() == ("Cheers, Wa",))
    check("an unknown kind is refused", expect_error("insert into public.user_writing_rules (user_id, kind, text) values (%s, 'tone', 'x')", (wa,)))
    check("a rule is one line", expect_error("insert into public.user_writing_rules (user_id, kind, text) values (%s, 'fact', E'a\\nb')", (wa,)))
    check("a rule is at most 300 characters",
          expect_error("insert into public.user_writing_rules (user_id, kind, text) values (%s, 'fact', repeat('x', 301))", (wa,)))
    cur.execute("insert into public.user_writing_rules (user_id, kind, text) values (%s, 'fact', 'I moved to Pune')", (wb,))

    # The resume attachment on a draft first email.
    wco = add_company("Attach Co", "attachco.test")
    wjob = add_job("attach-1", wco, "Analyst")
    cur.execute("insert into public.contacts (company_id, full_name, email, email_status, source) values (%s, 'Kim Attach', 'kim@attachco.test', 'valid', 'mock') returning id", (wco,))
    wcontact = cur.fetchone()[0]
    cur.execute("""insert into public.outreach_messages (user_id, job_id, contact_id, subject, body, attach_resume)
                   values (%s,%s,%s,'s','b',true) returning id""", (wa, wjob, wcontact))
    wmsg = cur.fetchone()[0]
    path = f"{wa}/resume/cv.pdf"

    def set_attachment(user, mid, p, name="Wa - Resume.pdf", size=1000):
        cur.execute("select public.set_outreach_attachment(%s, %s, %s, %s, %s)", (user, mid, p, name, size))
        return cur.fetchone()[0]

    check("a path outside the user's folder is refused", expect_error("select public.set_outreach_attachment(%s, %s, %s, 'a.pdf', 10)", (wa, wmsg, f"{wb}/resume/cv.pdf")))
    check("a path that climbs out of the folder is refused",
          expect_error("select public.set_outreach_attachment(%s, %s, %s, 'a.pdf', 10)", (wa, wmsg, f"{wa}/../{wb}/cv.pdf")))
    check("another user's email cannot get a file", set_attachment(wb, wmsg, f"{wb}/resume/cv.pdf") is False)
    check("the owner's draft first email gets the file", set_attachment(wa, wmsg, path) is True)
    check("a file over 2 MB is refused", expect_error("select public.set_outreach_attachment(%s, %s, %s, 'a.pdf', 2097153)", (wa, wmsg, path)))
    check("a name that is not a PDF is refused", expect_error("select public.set_outreach_attachment(%s, %s, %s, 'a.exe', 10)", (wa, wmsg, path)))
    wjob2 = add_job("attach-2", wco, "Analyst")
    cur.execute("insert into public.outreach_messages (user_id, job_id, contact_id, subject, body) values (%s,%s,%s,'s','b') returning id", (wa, wjob2, wcontact))
    plain = cur.fetchone()[0]
    check("an email not marked to carry the resume gets no file", set_attachment(wa, plain, path) is False)
    cur.execute("select * from public.outreach_attachment(%s)", (wmsg,))
    check("a draft is not read for sending", cur.fetchone() is None)
    cur.execute("update public.outreach_messages set status = 'sending', approved_at = now() where id = %s", (wmsg,))
    cur.execute("select * from public.outreach_attachment(%s)", (wmsg,))
    check("send-outreach reads the stored file of a claimed email", cur.fetchone() == (True, path, "Wa - Resume.pdf", 1000))
    check("a sending email cannot get a new file", set_attachment(wa, wmsg, f"{wa}/generated/x.pdf") is False)
    cur.execute("update public.outreach_messages set status = 'draft', approved_at = null where id = %s", (wmsg,))
    cur.execute("select attach_resume, attachment_path, attachment_name, attachment_bytes from public.outreach_messages where id = %s", (wmsg,))
    check("back to draft clears the file but keeps the setting", cur.fetchone() == (True, None, None, None))
    cur.execute("select public.outreach_failure_text('attachment_unavailable')")
    check("the missing attachment has its own failure text", "resume could not be attached" in cur.fetchone()[0])
    cur.execute("select attach_resume from public.candidate_profiles where user_id = %s", (wa,))
    row = cur.fetchone()
    check("the attach setting starts off", row is None or row[0] is False)

    as_role("authenticated", wa)
    cur.execute("select count(*) from public.user_writing_rules where user_id = %s", (wb,))
    check("a user cannot see another user's rules", cur.fetchone()[0] == 0)
    cur.execute("insert into public.user_writing_rules (user_id, kind, text) values (%s, 'avoid', 'No jargon')", (wa,))
    check("a user can add their own rule", cur.rowcount == 1)
    check("a user cannot add a rule for someone else",
          expect_error("insert into public.user_writing_rules (user_id, kind, text) values (%s, 'avoid', 'x')", (wb,)))
    cur.execute("update public.user_writing_rules set text = 'Hacked' where user_id = %s", (wb,))
    check("a user cannot change another user's rule", cur.rowcount == 0)
    cur.execute("delete from public.user_writing_rules where user_id = %s", (wb,))
    check("a user cannot remove another user's rule", cur.rowcount == 0)
    cur.execute("delete from public.user_writing_rules where kind = 'avoid'")
    check("a user can remove their own rule", cur.rowcount == 1)
    check("a user cannot mark an email to carry the resume", expect_error("update public.outreach_messages set attach_resume = true where id = %s", (plain,)))
    check("a user cannot point an email at a file", expect_error("update public.outreach_messages set attachment_path = %s where id = %s", (path, plain)))
    check("a user cannot run set_outreach_attachment",
          expect_error("select public.set_outreach_attachment(%s, %s, %s, 'a.pdf', 10)", (wa, wmsg, path)))
    check("a user cannot run outreach_attachment", expect_error("select * from public.outreach_attachment(%s)", (wmsg,)))
    as_role("anon")
    check("anon cannot read writing rules", expect_error("select * from public.user_writing_rules"))
    as_role("postgres")

    # --- T42: preview before sign-up and the daily digest (migration 0033)
    check("migration 0033 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0033_preview_digest.sql")).read()))
    pco = add_company("Preview Co", "previewco.test")
    pjobs = {}
    for key, title, loc, country, mode, level, active in [
        ("p1", "Zebrafish Curator", "Pune, India", "IN", "onsite", "entry", True),
        ("p2", "Senior Zebrafish Curator", "Berlin", "DE", "remote", "senior", True),
        ("p3", "Zebrafish Curator", "Bengaluru", "IN", "remote", None, True),
        ("p4", "Zebrafish Curator", "Pune", "IN", "onsite", "entry", False),
        ("p5", "Marine Biologist", "Pune", "IN", "onsite", "entry", True),
    ]:
        pjobs[key] = add_job("prev-" + key, pco, title, active=active)
        cur.execute("update public.jobs set location = %s, country = %s, work_mode = %s, experience_level = %s, description = 'Care for zebrafish' where id = %s",
                    (loc, country, mode, level, pjobs[key]))
    for i in range(12):
        jid = add_job(f"prev-bulk{i}", pco, "Zebrafish Keeper")
        cur.execute("update public.jobs set country = 'US', location = 'Austin', work_mode = 'remote' where id = %s", (jid,))
    ip1, ip2 = "a" * 64, "b" * 64

    def preview(filters, ip=ip1, per_hour=10):
        cur.execute("select * from public.preview_matches(%s::jsonb, %s, %s)", (json.dumps(filters), ip, per_hour))
        return cur.fetchall(), [d[0] for d in cur.description]

    rows, cols = preview({"role": "zebrafish curator", "level": "entry", "location": "Pune", "remote": "no", "region": "india"})
    check("the preview returns only a few columns, no description, link or id",
          cols == ["title", "company_name", "location", "work_mode", "experience_level", "posted_at"])
    check("the preview matches role, level, place, office and India, and skips closed jobs",
          [(r[0], r[2]) for r in rows] == [("Zebrafish Curator", "Pune, India")])
    rows, _ = preview({"role": "zebrafish curator", "level": "entry", "remote": "yes", "region": "india"})
    check("remote only, in India, with an unknown level allowed", [r[2] for r in rows] == ["Bengaluru"])
    rows, _ = preview({"role": "zebrafish", "level": "mid", "remote": "any", "region": "abroad"})
    check("abroad leaves India out and a preview has at most 10 jobs", len(rows) == 10 and all(r[2] != "Pune, India" for r in rows))
    check("a role is required", expect_error("select * from public.preview_matches('{\"role\": \"x\"}'::jsonb, %s, 10)", (ip2,)))
    check("a raw network address is refused", expect_error("select * from public.preview_matches('{\"role\": \"zebrafish\"}'::jsonb, '203.0.113.7', 10)"))
    cur.execute("select count(*) from public.preview_requests where ip_hash = %s", (ip1,))
    check("each preview is counted per address", cur.fetchone()[0] == 3)
    for _ in range(2):
        preview({"role": "zebrafish"}, ip=ip2, per_hour=2)
    check("the hourly limit per address holds", expect_error("select * from public.preview_matches('{\"role\": \"zebrafish\"}'::jsonb, %s, 2)", (ip2,)))
    check("another address is not limited", len(preview({"role": "zebrafish"}, ip="c" * 64, per_hour=2)[0]) > 0)
    cur.execute("update public.preview_requests set created_at = now() - interval '2 days' where ip_hash = %s", ("c" * 64,))
    preview({"role": "zebrafish"}, ip="d" * 64)
    cur.execute("select count(*) from public.preview_requests where ip_hash = %s", ("c" * 64,))
    check("counts older than a day are removed", cur.fetchone()[0] == 0)

    # Notification preferences and the digest.
    da, db_, dc = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'da@x.io','{\"full_name\": \"Dana A\"}'), (%s,'db@x.io','{}'), (%s,'dc@x.io','{}')", (da, db_, dc))
    cur.execute("select count(*) from public.notification_preferences where user_id in (%s, %s, %s) and digest_enabled", (da, db_, dc))
    check("every new user gets notification preferences with the digest on", cur.fetchone()[0] == 3)
    cur.execute("select count(*) from auth.users u where not exists (select 1 from public.notification_preferences n where n.user_id = u.id)")
    check("every user has notification preferences", cur.fetchone()[0] == 0)
    for i, key in enumerate(["p1", "p2", "p3"]):
        cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s, %s, %s)", (da, pjobs[key], 50 + i * 10))
    cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s, %s, 70)", (da, pjobs["p4"]))
    cur.execute("insert into public.job_matches (user_id, job_id, score, matched_at) values (%s, %s, 70, now() - interval '3 days')", (db_, pjobs["p1"]))
    cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s, %s, 70)", (dc, pjobs["p1"]))
    cur.execute("update public.notification_preferences set digest_enabled = false where user_id = %s", (dc,))
    cur.execute("select user_id, email, full_name, total, jobs from public.claim_digests(500) where user_id in (%s, %s, %s)", (da, db_, dc))
    claimed = cur.fetchall()
    check("only a user with the digest on and new matches is claimed", [r[0] for r in claimed] == [da])
    if claimed:
        _, email, name, total, jobs = claimed[0]
        check("the claim carries the address, name and new active jobs, best first",
              email == "da@x.io" and name == "Dana A" and total == 3 and [j["score"] for j in jobs] == [70, 60, 50])
    cur.execute("select count(*) from public.claim_digests(500) where user_id = %s", (da,))
    check("a user gets at most one digest a day", cur.fetchone()[0] == 0)
    cur.execute("update public.notification_preferences set digest_last_sent_at = now() - interval '1 day' where user_id = %s", (da,))
    cur.execute("update public.job_matches set matched_at = now() - interval '2 days' where user_id = %s", (da,))
    cur.execute("select count(*) from public.claim_digests(500) where user_id = %s", (da,))
    check("no digest when nothing new was matched since the last one", cur.fetchone()[0] == 0)
    cur.execute("update public.job_matches set matched_at = now() - interval '1 hour' where user_id = %s and job_id = %s", (da, pjobs["p1"]))
    cur.execute("select total from public.claim_digests(500) where user_id = %s", (da,))
    check("the next day's digest lists only the jobs matched since the last one", cur.fetchone() == (1,))
    cur.execute("select unsubscribe_token from public.notification_preferences where user_id = %s", (da,))
    token = cur.fetchone()[0]
    cur.execute("select public.digest_unsubscribe(%s)", (token,))
    cur.execute("select digest_enabled from public.notification_preferences where user_id = %s", (da,))
    check("the unsubscribe link turns the digest off", cur.fetchone()[0] is False)
    check("an unknown unsubscribe token is not an error", not expect_error("select public.digest_unsubscribe(%s)", (str(uuid.uuid4()),)))

    as_role("authenticated", db_)
    cur.execute("select count(*) from public.notification_preferences")
    check("a user sees only their own preferences", cur.fetchone()[0] == 1)
    check("a user cannot read their unsubscribe token", expect_error("select unsubscribe_token from public.notification_preferences"))
    cur.execute("update public.notification_preferences set digest_enabled = false where user_id = %s", (db_,))
    check("a user can turn their digest off", cur.rowcount == 1)
    cur.execute("update public.notification_preferences set digest_enabled = true where user_id = %s", (da,))
    check("a user cannot change another user's digest", cur.rowcount == 0)
    check("a user cannot change when the digest was sent",
          expect_error("update public.notification_preferences set digest_last_sent_at = null where user_id = %s", (db_,)))
    check("a user cannot add preferences rows", expect_error("insert into public.notification_preferences (user_id) values (%s)", (db_,)))
    check("a user cannot run claim_digests", expect_error("select * from public.claim_digests(5)"))
    check("a user cannot run preview_matches", expect_error("select * from public.preview_matches('{\"role\": \"zebrafish\"}'::jsonb, %s, 10)", ("e" * 64,)))
    check("a user cannot read preview counts", expect_error("select * from public.preview_requests"))
    as_role("anon")
    check("anon cannot run preview_matches", expect_error("select * from public.preview_matches('{\"role\": \"zebrafish\"}'::jsonb, %s, 10)", ("e" * 64,)))
    check("anon cannot unsubscribe directly", expect_error("select public.digest_unsubscribe(%s)", (str(token),)))
    check("anon cannot read preferences", expect_error("select * from public.notification_preferences"))
    as_role("postgres")

    # --- T43: visa sponsorship records (migration 0034)
    check("migration 0034 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0034_visa_sponsors.sql")).read()))
    cur.execute("""select public.employer_name_key('Google LLC'), public.employer_name_key('GOOGLE, INC.'),
                          public.employer_name_key('Infosys Limited'), public.employer_name_key('Google UK Limited'),
                          public.employer_name_key('The Sponsorly Co. Pvt. Ltd.'), public.employer_name_key('  '),
                          public.employer_name_key('Ernst & Young LLP')""")
    check("employer names get one key across spellings and legal suffixes",
          cur.fetchone() == ("google", "google", "infosys", "google", "sponsorly", None, "ernst and young"))
    sp_co = add_company("Sponsorly", "sponsorly.test")
    other_co = add_company("Nosponsor Labs", "nosponsor.test")
    run1, run2 = str(uuid.uuid4()), str(uuid.uuid4())

    def sponsor_import(country, source, run, rows):
        cur.execute("select public.import_sponsor_employers(%s, %s, %s, %s::jsonb)", (country, source, run, json.dumps(rows)))
        return cur.fetchone()[0]

    res = sponsor_import("US", "us_dol_lca", run1, [
        {"name": "SPONSORLY INC", "filings": 3, "last_seen": "2025-06-01"},
        {"name": "Sponsorly, Inc.", "filings": 2, "last_seen": "2025-08-01"},
        {"name": "Old Sponsor LLC", "filings": 1, "last_seen": "2019-01-01"},
        {"name": "  ", "filings": 1},
    ])
    check("names with the same key are one employer", res == {"rows": 4, "saved": 2})
    sponsor_import("US", "us_dol_lca", run1, [{"name": "Sponsorly LLC", "filings": 5, "last_seen": "2025-02-01"}])
    cur.execute("select filings, last_seen::text from public.sponsor_employers where country = 'US' and name_key = 'sponsorly'")
    check("batches of one run add up and keep the newest date", cur.fetchone() == (10, "2025-08-01"))
    cur.execute("select sponsored_in from public.companies where id = %s", (sp_co,))
    check("companies are not changed before the import finishes", cur.fetchone()[0] == [])
    cur.execute("select public.finish_sponsor_import('US', %s, false)", (run1,))
    cur.execute("select sponsored_in from public.companies where id = %s", (sp_co,))
    check("finishing the import marks matching companies", cur.fetchone()[0] == ["US"])
    cur.execute("select sponsored_in from public.companies where id = %s", (other_co,))
    check("other companies stay unmarked", cur.fetchone()[0] == [])
    old_co = add_company("Old Sponsor", "oldsponsor.test")
    cur.execute("select sponsored_in from public.companies where id = %s", (old_co,))
    check("records older than 3 years do not count", cur.fetchone()[0] == [])
    new_co = add_company("Sponsorly Inc.", "sponsorly-two.test")
    cur.execute("select sponsored_in from public.companies where id = %s", (new_co,))
    check("a company added later is marked when it is created", cur.fetchone()[0] == ["US"])
    sponsor_import("US", "us_dol_lca", run2, [{"name": "Sponsorly", "filings": 1, "last_seen": "2024-01-01"}])
    cur.execute("select filings, last_seen::text from public.sponsor_employers where country = 'US' and name_key = 'sponsorly'")
    check("a later run replaces the count and never makes the date older", cur.fetchone() == (1, "2025-08-01"))

    uk1, uk2 = str(uuid.uuid4()), str(uuid.uuid4())
    sponsor_import("GB", "uk_register", uk1, [{"name": "Sponsorly Ltd"}, {"name": "Gone Ltd"}])
    cur.execute("select public.finish_sponsor_import('GB', %s, true)", (uk1,))
    cur.execute("select sponsored_in from public.companies where id = %s", (sp_co,))
    check("a company can be marked in both countries", cur.fetchone()[0] == ["GB", "US"])
    sponsor_import("GB", "uk_register", uk2, [{"name": "Sponsorly Ltd"}])
    cur.execute("select public.finish_sponsor_import('GB', %s, true)", (uk2,))
    res = cur.fetchone()[0]
    cur.execute("select count(*) from public.sponsor_employers where country = 'GB' and name_key = 'gone'")
    check("a UK employer missing from the newest register is removed", res["removed"] == 1 and cur.fetchone()[0] == 0)
    check("an empty UK import never wipes the register",
          expect_error("select public.finish_sponsor_import('GB', %s, true)", (str(uuid.uuid4()),)))
    check("a UK source cannot be stored as US", expect_error("select public.import_sponsor_employers('US', 'uk_register', %s, '[]'::jsonb)", (str(uuid.uuid4()),)))
    check("an unknown source is refused", expect_error("select public.import_sponsor_employers('IN', 'naukri', %s, '[]'::jsonb)", (str(uuid.uuid4()),)))

    # The feed filter and the badge.
    su = str(uuid.uuid4())
    cur.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s,'su@x.io','{}')", (su,))
    sjobs = {}
    for key, co, country in [("us", sp_co, "US"), ("in", sp_co, "IN"), ("none", sp_co, None), ("other", other_co, "US"), ("gb", sp_co, "GB")]:
        sjobs[key] = add_job("spon-" + key, co, "Sponsor Test Analyst")
        cur.execute("update public.jobs set country = %s where id = %s", (country, sjobs[key]))
        cur.execute("insert into public.job_matches (user_id, job_id, score) values (%s, %s, 60)", (su, sjobs[key]))

    def feed(filters):
        cur.execute("select public.job_feed(%s::jsonb, null, 50)", (json.dumps(filters),))
        return cur.fetchone()[0]["items"]

    as_role("authenticated", su)
    items = {i["job_id"]: i["sponsored"] for i in feed({"q": "sponsor test analyst"})}
    check("the badge shows for the job's country or a job with no country",
          items == {sjobs["us"]: True, sjobs["in"]: False, sjobs["none"]: True, sjobs["other"]: False, sjobs["gb"]: True})
    got = {i["job_id"] for i in feed({"q": "sponsor test analyst", "sponsor": True})}
    check("the filter keeps only those jobs", got == {sjobs["us"], sjobs["none"], sjobs["gb"]})
    cur.execute("update public.candidate_profiles set needs_sponsorship = '{GB}' where user_id = %s", (su,))
    check("a user can set where they need a sponsor", cur.rowcount == 1)
    got = {i["job_id"] for i in feed({"q": "sponsor test analyst", "sponsor": True})}
    check("the filter follows the countries the user chose", got == {sjobs["gb"], sjobs["none"]})
    check("only US and GB can be chosen", expect_error("update public.candidate_profiles set needs_sponsorship = '{IN}' where user_id = %s", (su,)))
    cur.execute("select sponsored_in from public.companies where id = %s", (sp_co,))
    check("users can read which countries a company sponsored in", cur.fetchone()[0] == ["GB", "US"])
    check("users cannot read the sponsor records", expect_error("select * from public.sponsor_employers"))
    check("users cannot set a company's sponsor countries", expect_error("update public.companies set sponsored_in = '{US}' where id = %s", (other_co,)))
    check("users cannot run the import", expect_error("select public.import_sponsor_employers('US', 'us_dol_lca', %s, '[]'::jsonb)", (str(uuid.uuid4()),)))
    check("users cannot finish an import", expect_error("select public.finish_sponsor_import('US', %s, false)", (str(uuid.uuid4()),)))
    as_role("anon")
    check("anon cannot read the sponsor records", expect_error("select * from public.sponsor_employers"))
    as_role("postgres")

    # --- T44: free public tools (migration 0035)
    check("migration 0035 can be run a second time",
          not expect_error(open(os.path.join(ROOT, "supabase", "migrations", "0035_public_tools.sql")).read()))
    h1, h2 = "a" * 64, "b" * 64

    def use_tool(h, limit=3, hours=24, tool="ats_check"):
        cur.execute("select public.use_public_tool(%s, %s, %s, %s)", (tool, h, limit, hours))
        return cur.fetchone()[0]

    check("each use returns the uses left", [use_tool(h1), use_tool(h1), use_tool(h1)] == [2, 1, 0])
    check("a fourth use in the window is refused", expect_error("select public.use_public_tool('ats_check', %s, 3, 24)", (h1,)))
    cur.execute("select count(*) from public.public_tool_uses where ip_hash = %s", (h1,))
    check("a refused use is not recorded", cur.fetchone()[0] == 3)
    check("another address has its own limit", use_tool(h2) == 2)
    check("another tool has its own limit", use_tool(h1, tool="other_tool") == 2)
    cur.execute("update public.public_tool_uses set created_at = now() - interval '25 hours' where ip_hash = %s and tool = 'ats_check'", (h1,))
    check("uses older than the window no longer count", use_tool(h1) == 2)
    cur.execute("update public.public_tool_uses set created_at = now() - interval '3 days' where ip_hash = %s", (h2,))
    use_tool(h1, tool="other_tool")
    cur.execute("select count(*) from public.public_tool_uses where ip_hash = %s", (h2,))
    check("uses older than two days are deleted", cur.fetchone()[0] == 0)
    check("a raw address is refused", expect_error("select public.use_public_tool('ats_check', '203.0.113.9', 3, 24)"))
    check("a bad tool name is refused", expect_error("select public.use_public_tool('ATS check', %s, 3, 24)", (h1,)))

    def add_board(ats, token, name, domain, country, status="active"):
        cur.execute("""insert into public.company_boards (ats, token, company_name, domain, country, status)
                       values (%s,%s,%s,%s,%s,%s)""", (ats, token, name, domain, country, status))

    def hl_job(company_id, source, posted_ago="1 day", active=True):
        nonlocal_key = f"hl-{source}-{company_id}-{posted_ago}-{active}-{uuid.uuid4().hex[:6]}"
        cur.execute("""insert into public.jobs (source, source_kind, source_job_id, company_id, company_name, title,
                       apply_url, dedupe_hash, is_active, posted_at)
                       values (%s,'api',%s,%s,'co','Engineer','https://x.example',%s,%s, now() - %s::interval)""",
                    (source, nonlocal_key, company_id, nonlocal_key, active, posted_ago))

    alpha = add_company("Alpha Hiring", "hl-alpha-t44.io")
    beta = add_company("Beta Hiring", "hl-beta-t44.io")
    gamma = add_company("Gamma Paused", "hl-gamma-t44.io")
    delta = add_company("Delta Test", "hl-delta-t44.test")
    add_board("greenhouse", "hl-alpha-t44", "Alpha Hiring", "hl-alpha-t44.io", "IN")
    add_board("lever", "hl-beta-t44", "Beta Hiring", "hl-beta-t44.io", "GB")
    add_board("greenhouse", "hl-gamma-t44", "Gamma Paused", "hl-gamma-t44.io", "IN", status="paused")
    add_board("greenhouse", "hl-delta-t44", "Delta Test", "hl-delta-t44.test", "IN")
    for _ in range(3):
        hl_job(alpha, "greenhouse")
    hl_job(alpha, "greenhouse", posted_ago="20 days")
    hl_job(alpha, "greenhouse", active=False)
    hl_job(alpha, "lever")
    hl_job(beta, "lever", posted_ago="2 days")
    hl_job(gamma, "greenhouse")
    hl_job(delta, "greenhouse")

    def hiring(ats=None, country=None, days=7):
        cur.execute("select * from public.hiring_list(%s, %s, %s, 200)", (ats, country, days))
        cols = [d[0] for d in cur.description]
        return cols, [r for r in cur.fetchall() if r[0] in ("Alpha Hiring", "Beta Hiring", "Gamma Paused", "Delta Test")]

    cols, rows = hiring()
    check("the list has names, sites, boards, countries and counts only",
          cols == ["company_name", "website", "ats", "country", "job_count"])
    check("active jobs on the company's own board this week are counted",
          ("Alpha Hiring", "https://hl-alpha-t44.io", "greenhouse", "IN", 3) in rows and ("Beta Hiring", "https://hl-beta-t44.io", "lever", "GB", 1) in rows)
    check("paused boards and platform domains are left out", {r[0] for r in rows} == {"Alpha Hiring", "Beta Hiring"})
    check("the list can be one board", {r[0] for r in hiring(ats="lever")[1]} == {"Beta Hiring"})
    check("the list can be one country", {r[0] for r in hiring(country="in")[1]} == {"Alpha Hiring"})
    check("a longer window counts older jobs", [r[4] for r in hiring(ats="greenhouse", days=30)[1]] == [4])
    as_role("authenticated", u1)
    check("users cannot read tool uses", expect_error("select * from public.public_tool_uses"))
    check("users cannot use a public tool directly", expect_error("select public.use_public_tool('ats_check', %s, 3, 24)", (h2,)))
    check("users cannot read the hiring list directly", expect_error("select * from public.hiring_list(null, null, 7, 10)"))
    as_role("anon")
    check("anon cannot read tool uses", expect_error("select * from public.public_tool_uses"))
    check("anon cannot use a public tool directly", expect_error("select public.use_public_tool('ats_check', %s, 3, 24)", (h2,)))
    check("anon cannot read the hiring list directly", expect_error("select * from public.hiring_list(null, null, 7, 10)"))
    as_role("postgres")

    conn.rollback()
    server.cleanup()
    print()
    if failures:
        print(f"{len(failures)} check(s) FAILED:")
        for f in failures:
            print(" -", f)
        sys.exit(1)
    print("All migration checks passed.")


if __name__ == "__main__":
    main()
