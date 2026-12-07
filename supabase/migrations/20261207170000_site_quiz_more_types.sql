-- Two more kinds of quiz question (WC-338): Choose all that apply and Type the
-- answer. In a key and in an attempt's choices, both may now hold a list:
--
--   multi   key: [every right answer id]   choice: [ticked ids]
--   typed   key: [accepted words]          choice: "typed words"
--
-- take_site_quiz is replaced to accept and mark them, by the same rules as
-- core/siteQuizzes.ts. The key's size limit rises, because 20 questions with 10
-- accepted answers of 120 characters each do not fit in the old 5000 bytes.
-- Changes no row. Safe to re-run.

alter table public.site_quiz_keys drop constraint if exists site_quiz_keys_answers_check;
alter table public.site_quiz_keys add constraint site_quiz_keys_answers_check
  check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 100000);

-- Whether `choice` is something the question `q` can be answered with.
create or replace function private.site_quiz_choice_fits(q jsonb, choice jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(case q ->> 'kind'
    when 'truefalse' then jsonb_typeof(choice) = 'string' and choice #>> '{}' in ('true', 'false')
    when 'choice' then jsonb_typeof(choice) = 'string' and q -> 'answers' @> jsonb_build_array(jsonb_build_object('id', choice #>> '{}'))
    when 'typed' then jsonb_typeof(choice) = 'string' and choice #>> '{}' ~ '\S' and length(choice #>> '{}') <= 120
    when 'multi' then case when jsonb_typeof(choice) = 'array' then (
      select count(*) > 0
         and count(distinct c) = count(*)
         and bool_and(jsonb_typeof(c) = 'string' and q -> 'answers' @> jsonb_build_array(jsonb_build_object('id', c #>> '{}')))
      from jsonb_array_elements(choice) as c) end
  end, false);
$$;

-- One id: the same id. A list answered by a list: exactly those. A list
-- answered by words: any one of them, ignoring capitals and end spaces.
create or replace function private.site_quiz_choice_is_right(answer jsonb, choice jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(case
    when jsonb_typeof(answer) = 'string' then choice = answer
    when jsonb_typeof(choice) = 'array' then choice @> answer and answer @> choice
    when jsonb_typeof(choice) = 'string' then exists (
      select 1 from jsonb_array_elements_text(answer) as a
      where lower(regexp_replace(a, '^\s+|\s+$', '', 'g')) = lower(regexp_replace(choice #>> '{}', '^\s+|\s+$', '', 'g')))
  end, false);
$$;

revoke execute on function private.site_quiz_choice_fits(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function private.site_quiz_choice_is_right(jsonb, jsonb) from public, anon, authenticated;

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

  -- Every question on the page has a right answer in the key, and a choice of
  -- the shape its kind takes; nothing else is sent.
  select count(*),
         count(*) filter (where key ? (q ->> 'id') and private.site_quiz_choice_fits(q, take_site_quiz.choices -> (q ->> 'id'))),
         count(*) filter (where private.site_quiz_choice_is_right(key -> (q ->> 'id'), take_site_quiz.choices -> (q ->> 'id')))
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
