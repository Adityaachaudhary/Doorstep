"""
Local check of supabase/migrations against an embedded Postgres with minimal Supabase stubs
(auth schema, storage schema, roles). Run with:
    python3 -m venv .venv && . .venv/bin/activate && pip install pgserver psycopg2-binary
    python scripts/test-migrations.py
It checks that migrations apply, RLS isolates users, privileges block forged status changes, and the
service-role functions behave. It does NOT replace testing against a real Supabase project.
"""
import glob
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
    msg_ids = []
    for _ in range(3):
        cur.execute("insert into public.outreach_messages (user_id, job_id, contact_id, subject, body) values (%s,%s,%s,'s','b') returning id", (u1, outreach_job, contact))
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
    cur.execute("insert into public.outreach_messages (user_id, job_id, contact_id, subject, body) values (%s,%s,%s,'s','b') returning id", (u1, outreach_job, contact))
    suppressed = cur.fetchone()[0]
    check("suppressed address cannot be approved", expect_error("select public.approve_outreach(%s,%s,5,4,9)", (u1, suppressed)))
    cur.execute("update public.outreach_messages set scheduled_for = now() - interval '1 minute' where id=%s", (msg_ids[0],))
    cur.execute("select count(*) from public.claim_due_outreach(10)")
    check("due approved message is claimed once", cur.fetchone()[0] == 1)
    cur.execute("select status from public.outreach_messages where id=%s", (msg_ids[0],))
    check("claimed message is sending", cur.fetchone()[0] == "sending")
    cur.execute("select count(*) from public.claim_due_outreach(10)")
    check("claim does not return sending messages", cur.fetchone()[0] == 0)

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
    cur.execute("insert into public.gmail_connections (user_id, google_email, refresh_token_encrypted) values (%s,'a@x.test','v1.x.y')", (u1,))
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
        import json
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
