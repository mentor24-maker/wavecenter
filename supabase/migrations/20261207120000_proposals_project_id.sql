-- A proposal can say which project it is about (WC-333, Dane: "Give
-- proposals a project field and fill the Proposals pod"). The field is
-- optional and empty by default, so existing proposals are untouched.
-- Deleting a project un-links its proposals; it never deletes them.
--
-- Who may set it: nothing new. The owner-only row-level security policies on
-- proposals (20261102210000_proposals.sql) cover every column of a row, so
-- only the member who made a proposal can set or change its project.
--
-- Scoring: picking, changing or clearing a proposal's project is a change to
-- the proposal, so it earns what "Changed a proposal" already earns
-- (20261123170000_score_changed_a_proposal.sql). The database clearing it
-- because the project was deleted is not a change anyone made, and records
-- nothing.
--
-- No new table. Additive only. Safe to re-run.

alter table public.proposals
  add column if not exists project_id uuid references public.projects (id) on delete set null;

create index if not exists proposals_project_id_idx on public.proposals (project_id);

create or replace function public.proposals_score_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid := auth.uid();
begin
  if v_member is null or new.owner_id is distinct from v_member then
    return null;
  end if;
  -- Nothing changed but a parent or a project that was just deleted, which
  -- the database cleared by itself.
  if (old.title, old.notes, old.points, old.priority, old.status)
       is not distinct from (new.title, new.notes, new.points, new.priority, new.status)
     and (old.parent_proposal_id is not distinct from new.parent_proposal_id
          or (new.parent_proposal_id is null
              and not exists (select 1 from public.proposals p where p.id = old.parent_proposal_id)))
     and (old.project_id is not distinct from new.project_id
          or (new.project_id is null
              and not exists (select 1 from public.projects p where p.id = old.project_id))) then
    return null;
  end if;
  perform public.record_engagement(v_member, 'changed_a_proposal', new.tool, null);
  return null;
end;
$$;

drop trigger if exists proposals_score_changed on public.proposals;
create trigger proposals_score_changed
  after update of title, notes, points, priority, status, parent_proposal_id, project_id on public.proposals
  for each row
  when ((old.title, old.notes, old.points, old.priority, old.status, old.parent_proposal_id, old.project_id)
        is distinct from (new.title, new.notes, new.points, new.priority, new.status, new.parent_proposal_id, new.project_id))
  execute function public.proposals_score_changed();

revoke execute on function public.proposals_score_changed() from public, anon, authenticated;

notify pgrst, 'reload schema';
