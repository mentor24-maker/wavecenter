-- Task points on a scale 20 times larger (WC-328).
--
-- Dane, 2026-12-06: "I think the proportion should probably be at least 10:1
-- in terms of Task oriented vs granular." and, once he saw the points were
-- editable: "So yes, basically we just boost those numbers. The proportion
-- really is fairly arbitrary for now. We just need to be in the right
-- range." Task points averaged about 7 against about 13 automatic (granular)
-- points per task. Multiplying the task scale by 20 (core/taskFactors.ts
-- TASK_POINTS_SCALE) puts them near 10 to 1.
--
-- What changes, all in this one migration so a failure leaves nothing
-- half-scaled:
--
--   1. The AI score formula is S x D x (R + M) x 4 (it was / 5), so it runs
--      from 8 to 1,000 (it was 1 to 50). The table's two checks and the
--      formula inside record_ai_task_rating change to match core's aiScore.
--   2. Old ratings. They are kept as they were made in every respect except
--      one: each stored ai_score is worked out again from the ratings it
--      already holds, with the new formula, so it equals what core's aiScore
--      gives for them. That is the choice that keeps every task's final score
--      right: 20 times the old score would be off by up to 10 from the
--      formula's own number (old scores were rounded to a whole number
--      first), and the table's check would refuse it. The factors, reasons,
--      models and times are untouched.
--   3. Every task's owner's score (tasks.owner_points), every task's stored
--      points, and every member's points vote (task_votes.points) are
--      multiplied by 20, once. Open tasks then take their final score again
--      from the scaled parts; done tasks keep their locked points x 20.
--   4. The old values are kept in side columns (points_before_scale,
--      owner_points_before_scale) until Dane has looked at the result. A
--      row is rescaled only while its points_scaled_at is empty, so running
--      this migration again changes nothing. New rows are born with a
--      points_scaled_at (the column's default), so they are never rescaled.
--      A member's own save cannot write these columns (a trigger refuses it,
--      so the kept old values stay as they were).
--   5. Before anything changes, a check names any row whose points, owner's
--      score or vote would pass the 32-bit limit (2,147,483,647) once
--      multiplied by 20, and stops the whole migration with a plain message.
--
-- Not anyone's action, so nothing is scored and no date moves: every
-- trigger on the three tables is held back for the rescale and turned back
-- on before the end. The ledger (engagements) and the granular rules
-- (game_scoring_rules) are not touched. Proposals' points are not touched
-- either: they are a request, not a task's score.
--
-- Safe to re-run. Plain-words explanation: docs/scoring/globular.md.

-- 1. Side columns and the "already rescaled" mark ----------------------------

alter table public.tasks add column if not exists points_before_scale integer;
alter table public.tasks add column if not exists owner_points_before_scale integer;
alter table public.tasks add column if not exists points_scaled_at timestamptz;
alter table public.task_votes add column if not exists points_before_scale integer;
alter table public.task_votes add column if not exists points_scaled_at timestamptz;

comment on column public.tasks.points_before_scale is
  'The task''s points before the 2026-12-06 rescale by 20 (WC-328). Kept until Dane has looked at the result.';
comment on column public.tasks.owner_points_before_scale is
  'The owner''s score before the 2026-12-06 rescale by 20 (WC-328).';
comment on column public.tasks.points_scaled_at is
  'When this task''s points were rescaled by 20 (WC-328). Empty means not yet; new tasks are born with it set.';
comment on column public.task_votes.points_before_scale is
  'The vote''s points before the 2026-12-06 rescale by 20 (WC-328).';
comment on column public.task_votes.points_scaled_at is
  'When this vote was rescaled by 20 (WC-328). Empty means not yet; new votes are born with it set.';

-- 1b. Refuse a value that would overflow, before anything is changed ----------

do $$
declare
  v_msg text;
begin
  select string_agg(format('%s %s (%s = %s)', o.src, o.row_id, o.col, o.val), '; ')
    into v_msg
    from (
      select 'task' as src, id::text as row_id, 'points' as col, points as val from public.tasks
       where points_scaled_at is null and points > 107374182
      union all
      select 'task', id::text, 'owner_points', owner_points from public.tasks
       where points_scaled_at is null and owner_points > 107374182
      union all
      select 'vote', task_id::text || ' / ' || member_id::text, 'points', points from public.task_votes
       where points_scaled_at is null and points > 107374182
    ) o;
  if v_msg is not null then
    raise exception 'Task points cannot be multiplied by 20: these values are above 107,374,182 and would pass the largest whole number the database holds. Lower them first, then rerun. Nothing was changed. %', v_msg
      using errcode = '22003';
  end if;
end;
$$;

-- 2. Hold the triggers back --------------------------------------------------

alter table public.tasks disable trigger user;
alter table public.task_votes disable trigger user;
alter table public.ai_task_ratings disable trigger user;

-- 3. The AI score: new limits, new formula, old ratings worked out again ------

alter table public.ai_task_ratings drop constraint if exists ai_task_ratings_score_is_the_formula;
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.ai_task_ratings'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%ai_score%'
  loop
    execute format('alter table public.ai_task_ratings drop constraint %I', c.conname);
  end loop;
end;
$$;

update public.ai_task_ratings
   set ai_score = greatest(1, round(scope * difficulty * (relevance + demand) * 4)::integer)
 where ai_score is distinct from greatest(1, round(scope * difficulty * (relevance + demand) * 4)::integer);

alter table public.ai_task_ratings
  add constraint ai_task_ratings_ai_score_range check (ai_score between 1 and 1000);
-- The AI score is the formula's, never the AI's own number:
-- S x D x (R + M) x 4, rounded once, a half rounding up, never less than 1 (core's aiScore).
alter table public.ai_task_ratings
  add constraint ai_task_ratings_score_is_the_formula
  check (ai_score = greatest(1, round(scope * difficulty * (relevance + demand) * 4)::integer));

-- As in 20261104120000_ai_task_factor_ratings.sql, except the formula.
create or replace function public.record_ai_task_rating(
  task uuid, instruction_version text, fingerprint text, tool text, models jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if models is null or jsonb_typeof(models) <> 'array' or jsonb_array_length(models) = 0 then
    raise exception 'A rating pass needs at least one model''s rating. Nothing was saved.' using errcode = '22023';
  end if;

  with pass as (
    select btrim(m->>'model') as model,
           (m->>'scope')::integer as scope, (m->>'difficulty')::integer as difficulty,
           (m->>'relevance')::integer as relevance, (m->>'demand')::integer as demand,
           btrim(m->>'scope_reason') as scope_reason, btrim(m->>'difficulty_reason') as difficulty_reason,
           btrim(m->>'relevance_reason') as relevance_reason, btrim(m->>'demand_reason') as demand_reason
      from jsonb_array_elements(models) m
  ), averaged as (
    select avg(scope) as s, avg(difficulty) as d, avg(relevance) as r, avg(demand) as m from pass
  ), parent as (
    insert into public.ai_task_ratings (task_id, scope, difficulty, relevance, demand, ai_score, instruction_version, fingerprint, tool)
    select task, a.s, a.d, a.r, a.m,
           greatest(1, round(a.s * a.d * (a.r + a.m) * 4)::integer),
           btrim(instruction_version), btrim(fingerprint), btrim(tool)
      from averaged a
    returning id
  ), children as (
    insert into public.ai_task_model_ratings (rating_id, model, scope, difficulty, relevance, demand,
                                              scope_reason, difficulty_reason, relevance_reason, demand_reason)
    select parent.id, p.model, p.scope, p.difficulty, p.relevance, p.demand,
           p.scope_reason, p.difficulty_reason, p.relevance_reason, p.demand_reason
      from pass p cross join parent
    returning rating_id
  )
  select id into v_id from parent;

  return v_id;
end;
$$;

revoke execute on function public.record_ai_task_rating(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_ai_task_rating(uuid, text, text, text, jsonb) to service_role;

-- 4. Votes, owners' scores and stored points, once -----------------------------

update public.task_votes
   set points_before_scale = points,
       points = points * 20,
       points_scaled_at = now()
 where points_scaled_at is null;

update public.tasks
   set points_before_scale = points,
       owner_points_before_scale = owner_points,
       owner_points = owner_points * 20,
       points = points * 20,
       points_scaled_at = now()
 where points_scaled_at is null;

-- Open tasks take their final score again from the scaled parts (the AI
-- score above, the owner's and the others' x 20), so none averages two
-- scales. Done tasks keep their locked points, scaled above.
update public.tasks t
   set points = private.task_final_points(t.id, t.owner_id, t.owner_points)
 where t.status <> 'done'
   and t.points is distinct from private.task_final_points(t.id, t.owner_id, t.owner_points);

-- From here on, new rows are born rescaled.
alter table public.tasks alter column points_scaled_at set default now();
alter table public.task_votes alter column points_scaled_at set default now();

-- 5. Triggers back on --------------------------------------------------------

alter table public.tasks enable trigger user;
alter table public.task_votes enable trigger user;
alter table public.ai_task_ratings enable trigger user;

-- 6. Members cannot write the kept old values or the rescale mark ------------
-- tasks and task_votes grant insert and update on the whole table to members,
-- and a column cannot be taken back from a whole-table grant, so a trigger
-- refuses the change out loud. The service key (no member signed in) and the
-- migration itself are not refused.

create or replace function private.refuse_scale_columns_from_members()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.points_before_scale is not null
       or to_jsonb(new)->'owner_points_before_scale' <> 'null'::jsonb then
      raise exception 'The kept pre-rescale values are not yours to set. Nothing was saved.' using errcode = '42501';
    end if;
    new.points_scaled_at := now();
  elsif new.points_before_scale is distinct from old.points_before_scale
     or new.points_scaled_at is distinct from old.points_scaled_at
     or to_jsonb(new)->'owner_points_before_scale' is distinct from to_jsonb(old)->'owner_points_before_scale' then
    raise exception 'The kept pre-rescale values are not yours to change. Nothing was saved.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_refuse_scale_columns on public.tasks;
create trigger tasks_refuse_scale_columns before insert or update on public.tasks
  for each row execute function private.refuse_scale_columns_from_members();
drop trigger if exists task_votes_refuse_scale_columns on public.task_votes;
create trigger task_votes_refuse_scale_columns before insert or update on public.task_votes
  for each row execute function private.refuse_scale_columns_from_members();

notify pgrst, 'reload schema';
