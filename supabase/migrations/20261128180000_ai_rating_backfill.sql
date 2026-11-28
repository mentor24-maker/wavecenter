-- The AI sets the points of Dane's own tasks (WC-266).
--
-- Dane, 2026-11-28, on "Apply task scoring algorithm to Dane's scores":
-- "Apply the task scoring algorithm to all of my tasks and set my points
-- accordingly. In a way, this is me, as the founder, saying that I shouldn't
-- set my own values on the original tasks. I'll leave it to AI to set the
-- value of my tasks algorithmically." Asked whether his own owner's score
-- still counts, he answered "A": AI only.
--
-- scripts/ai_rating_backfill.mjs first has the AI rate every one of his
-- tasks, done ones included (core/aiTaskRater.ts, `includeDone`). Then it
-- calls this function once with the ids of the owner's tasks whose newest
-- AI rating is up to date (it matches the task as it stands and today's
-- rating instructions; core/aiTaskRater.ts `upToDateIds`). For every one of
-- those tasks that is the owner's and has an AI rating:
--
--   - clears the owner's score (tasks.owner_points), so it is left out of
--     the final score from now on, unless the owner types a new one on an
--     open task;
--   - sets the points to the final score without it
--     (private.task_final_points with no owner's score: the AI score,
--     averaged with other members' points votes), on done tasks too, whose
--     points are otherwise locked;
--   - marks the change with the tool `ai-rating-backfill`.
--
-- A task not in the list is left as it is: one with no AI rating yet, and
-- one whose re-rating failed or was not reached this run, whose only rating
-- is outdated (so its owner's score is never cleared on an old rating). A
-- task already set is
-- skipped, so a second call changes nothing. It returns one row per changed
-- task, with its points and owner's score before, for the script's report.
--
-- Not anyone's action, so nothing is scored and no date moves:
--   - wavecenter.vote_apply ("the rule, not the owner, is changing this
--     task") keeps tasks_owner_points_set and tasks_points_owner_only out;
--   - wavecenter.backfill tells tasks_score to score nobody;
--   - tasks_touch is held back, so neither updated_at nor completed_at moves;
--   - tasks_owner_points, which always keeps the owner's score as it was on
--     an update, is held back so the score can be cleared.
-- The triggers are turned back on before the function returns; if anything
-- fails, the whole call rolls back, the triggers' state with it.
--
-- The service key only: no member, not even an admin, may call it.
-- Plain-words explanation: docs/scoring/globular.md. Safe to re-run.

create or replace function public.ai_rating_backfill_points(p_owner uuid, p_task_ids uuid[])
returns table (
  task_id uuid,
  title text,
  status text,
  before_points integer,
  after_points integer,
  owner_points_before integer
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_owner is null then
    raise exception 'The backfill needs the owner whose tasks it sets. Nothing was changed.' using errcode = '22023';
  end if;
  if p_task_ids is null then
    raise exception 'The backfill needs the list of tasks whose AI rating is up to date. Nothing was changed.' using errcode = '22023';
  end if;

  perform set_config('wavecenter.vote_apply', 'on', true);
  perform set_config('wavecenter.backfill', 'on', true);
  alter table public.tasks disable trigger tasks_touch;
  alter table public.tasks disable trigger tasks_owner_points;

  return query
  with target as (
    select t.id, t.points as old_points, t.owner_points as old_owner_points,
           private.task_final_points(t.id, t.owner_id, null) as new_points
      from public.tasks t
     where t.owner_id = p_owner
       and t.id = any(p_task_ids)
       and exists (select 1 from public.ai_task_ratings r where r.task_id = t.id)
  ), changed as (
    update public.tasks t
       set owner_points = null,
           points = g.new_points,
           tool = 'ai-rating-backfill'
      from target g
     where t.id = g.id
       and (g.old_owner_points is not null or g.old_points is distinct from g.new_points)
    returning t.id, t.title, t.status, g.old_points, t.points, g.old_owner_points
  )
  select c.id, c.title, c.status::text, c.old_points, c.points, c.old_owner_points
    from changed c;

  alter table public.tasks enable trigger tasks_owner_points;
  alter table public.tasks enable trigger tasks_touch;
  perform set_config('wavecenter.backfill', 'off', true);
  perform set_config('wavecenter.vote_apply', 'off', true);
end;
$$;

revoke execute on function public.ai_rating_backfill_points(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.ai_rating_backfill_points(uuid, uuid[]) to service_role;

notify pgrst, 'reload schema';
