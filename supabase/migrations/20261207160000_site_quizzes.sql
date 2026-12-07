-- The website manager's Quiz module (WC-337; Dane: "Add a quiz module.
-- Similar to the poll module, except it has correct answers.").
--
--   site_quiz_keys       a quiz's right answers: {question id: answer id}.
--                        Only website managers read or add one; none is ever
--                        changed (new answers are a new row). The page holds
--                        only the row's id.
--   site_quiz_attempts   one row per member per quiz (a quiz is one module on
--                        one page): what they chose, the key it was marked
--                        with, the score and when
--   take_site_quiz       marks a member's choices against the key and records
--                        the attempt: the only way one is made
--
-- The rules live in core/siteQuizzes.ts; the database repeats them:
--
--   * published pages are read by anyone, so    a check on site_pages and
--     no right answer may be saved in one       site_sections
--   * a member cannot read a key                the select policy
--   * a member cannot record a score of their   no insert, update or delete
--     own choosing, change or delete one        grant on attempts
--   * once per quiz                             the primary key
--   * a member reads only their own attempts    the select policy
--
-- An attempt goes with its page or its member. Additive only. Safe to re-run.

create table if not exists public.site_quiz_keys (
  id          uuid        primary key default gen_random_uuid(),
  answers     jsonb       not null check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 5000),
  created_by  uuid        default auth.uid() references auth.users (id) on delete set null,
  tool        text        not null default 'wavecenter' check (length(btrim(tool)) > 0),
  created_at  timestamptz not null default now()
);

-- Engineering rule 2: row-level security is on from the moment each table
-- exists. Start from no rights at all and grant only what is used.
alter table public.site_quiz_keys enable row level security;

revoke all on public.site_quiz_keys from anon, authenticated;
grant select on public.site_quiz_keys to authenticated;
grant insert (answers, tool) on public.site_quiz_keys to authenticated;

drop policy if exists "site_quiz_keys: a website manager reads them" on public.site_quiz_keys;
drop policy if exists "site_quiz_keys: a website manager adds one" on public.site_quiz_keys;
create policy "site_quiz_keys: a website manager reads them" on public.site_quiz_keys
  for select to authenticated using ((select private.may('site.edit')));
create policy "site_quiz_keys: a website manager adds one" on public.site_quiz_keys
  for insert to authenticated with check ((select private.may('site.edit')));

alter table public.site_pages drop constraint if exists site_pages_no_quiz_answers;
alter table public.site_pages add constraint site_pages_no_quiz_answers
  check (not jsonb_path_exists(layout_sections, '$.**.correct'));
alter table public.site_sections drop constraint if exists site_sections_no_quiz_answers;
alter table public.site_sections add constraint site_sections_no_quiz_answers
  check (not jsonb_path_exists(section, '$.**.correct'));

create table if not exists public.site_quiz_attempts (
  page_id    uuid        not null references public.site_pages (id) on delete cascade,
  module_id  text        not null check (module_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  member_id  uuid        not null references auth.users (id) on delete cascade,
  choices    jsonb       not null,
  answers    jsonb       not null,
  score      integer     not null,
  total      integer     not null check (total > 0 and score between 0 and total),
  tool       text        not null check (length(btrim(tool)) > 0),
  taken_at   timestamptz not null default now(),
  primary key (page_id, module_id, member_id)
);

alter table public.site_quiz_attempts enable row level security;

revoke all on public.site_quiz_attempts from anon, authenticated;
grant select on public.site_quiz_attempts to authenticated;

drop policy if exists "site_quiz_attempts: a member reads their own" on public.site_quiz_attempts;
create policy "site_quiz_attempts: a member reads their own" on public.site_quiz_attempts
  for select to authenticated using (member_id = (select auth.uid()));

-- Mark `choices` ({question id: answer id}) for the quiz `module` on published
-- page `page` and record the signed-in member's attempt. Security definer,
-- because the member may neither read the key nor write the attempts. A
-- section that follows a saved original (WC-212) holds the original's modules.
-- Errors: 42501 signed out; P0002 the quiz or its key is not there; 22023 the
-- choices do not answer every question; 23505 already taken.
create or replace function public.take_site_quiz(page uuid, module text, choices jsonb, tool text default 'wavecenter')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  quiz jsonb;
  key jsonb;
  questions integer;
  fit integer;
  score integer;
begin
  if auth.uid() is null then
    raise exception 'sign in to take a quiz' using errcode = '42501';
  end if;

  select m.module into quiz
  from public.site_pages p
  cross join lateral jsonb_array_elements(p.layout_sections) as s(section)
  left join public.site_sections o
    on s.section -> 'linked' = 'true'::jsonb and o.id::text = s.section ->> 'savedSectionId'
  cross join lateral jsonb_array_elements(coalesce(o.section, s.section) -> 'modules') as m(module)
  where p.id = take_site_quiz.page and p.is_published
    and m.module ->> 'id' = take_site_quiz.module and m.module ->> 'type' = 'quiz'
  limit 1;

  select k.answers into key from public.site_quiz_keys k where k.id::text = quiz -> 'settings' ->> 'keyId';
  if key is null then
    raise exception 'this quiz or its answers are not there' using errcode = 'P0002';
  end if;

  -- Every question on the page has a right answer in the key, and a choice
  -- that is one of its own answers; nothing else is sent.
  select count(*),
         count(*) filter (where key ? (q ->> 'id') and case q ->> 'kind'
           when 'truefalse' then take_site_quiz.choices ->> (q ->> 'id') in ('true', 'false')
           else q -> 'answers' @> jsonb_build_array(jsonb_build_object('id', take_site_quiz.choices ->> (q ->> 'id')))
         end),
         count(*) filter (where take_site_quiz.choices ->> (q ->> 'id') = key ->> (q ->> 'id'))
    into questions, fit, score
  from jsonb_array_elements(quiz -> 'settings' -> 'questions') as q;

  if questions = 0 or fit is distinct from questions
     or jsonb_typeof(take_site_quiz.choices) is distinct from 'object'
     or (select count(*) from jsonb_object_keys(take_site_quiz.choices)) <> questions
     or (select count(*) from jsonb_object_keys(key)) <> questions then
    raise exception 'answer every question of the quiz as it is now' using errcode = '22023';
  end if;

  insert into public.site_quiz_attempts (page_id, module_id, member_id, choices, answers, score, total, tool)
  values (take_site_quiz.page, take_site_quiz.module, auth.uid(), take_site_quiz.choices, key, score, questions, take_site_quiz.tool);
end;
$$;

revoke execute on function public.take_site_quiz(uuid, text, jsonb, text) from public, anon;
grant execute on function public.take_site_quiz(uuid, text, jsonb, text) to authenticated;

notify pgrst, 'reload schema';
