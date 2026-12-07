-- A task can say which project it belongs to (WC-332). Optional: existing
-- tasks start with none. Deleting a project leaves its tasks in place with no
-- project. Row-level security on tasks is unchanged, so whoever may already
-- change a task may change its project.

alter table public.tasks
  add column if not exists project_id uuid null references public.projects (id) on delete set null;
create index if not exists tasks_project_id_idx on public.tasks (project_id);

-- tasks_score as 20261103130000_anti_farming_first_step.sql left it, plus one
-- rule: the database clearing a deleted project's id scores nothing.
create or replace function public.tasks_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_owner uuid := coalesce(new.owner_id, old.owner_id);
begin
  -- The member's account is being deleted, and their tasks with it.
  if not exists (select 1 from auth.users u where u.id = v_owner) then
    return null;
  end if;
  -- The vote trigger (task_votes_apply) is putting the members' average on
  -- the task: that is the voter's engagement, already scored, not the
  -- owner's.
  if coalesce(current_setting('wavecenter.vote_apply', true), '') = 'on' then
    return null;
  end if;
  -- evolution_backfill_task is giving an old Evolution card its task:
  -- nobody made a task just now, so nothing is scored.
  if coalesce(current_setting('wavecenter.backfill', true), '') = 'on' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform public.record_engagement(new.owner_id, 'made_task', new.tool, new.id);
  elsif tg_op = 'DELETE' then
    perform public.record_engagement(old.owner_id, 'deleted_task', public.engagement_tool(old.tool), old.id);
  else
    -- Saved with nothing different: not an action, so nothing is scored.
    if (to_jsonb(new) - 'updated_at' - 'tool' - 'completed_at')
       = (to_jsonb(old) - 'updated_at' - 'tool' - 'completed_at') then
      return null;
    end if;
    -- Its parent was just deleted and the database let it go: that delete
    -- was the engagement, already scored.
    if old.parent_task_id is not null and new.parent_task_id is null
       and not exists (select 1 from public.tasks t where t.id = old.parent_task_id) then
      return null;
    end if;
    -- Its project was just deleted and the database let it go: whoever
    -- deleted the project did that, not the task's owner.
    if old.project_id is not null and new.project_id is null
       and not exists (select 1 from public.projects p where p.id = old.project_id) then
      return null;
    end if;
    if new.agent_ticket_url is not null and old.agent_ticket_url is null then
      v_kind := 'handed_to_agents';
    elsif new.status = 'done' and old.status is distinct from 'done'
          and not exists (select 1 from public.engagements e
                          where e.task_id = new.id and e.kind = 'finished_task') then
      v_kind := 'finished_task';
    else
      v_kind := 'changed_task';
    end if;
    perform public.record_engagement(new.owner_id, v_kind, new.tool, new.id);
  end if;
  return null;
end;
$$;
revoke execute on function public.tasks_score() from public, anon, authenticated;

notify pgrst, 'reload schema';
