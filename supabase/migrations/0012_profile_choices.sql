-- Part 12: the user's answers to resume-versus-LinkedIn conflicts (task T10, onboarding step 4).
-- Shape: { "current_title": "resume" | "linkedin", "location": ..., "name": ... }.
-- Like search_profile, it is written only by service code (the merge service), after validation; users can
-- read it through the existing table select grant and have no update grant on it.
alter table public.candidate_profiles
  add column profile_choices jsonb not null default '{}'::jsonb;
