-- A team's discussion board (WC-327, Dane, 2026-12-06: "There should be a
-- discussion forum for every team, as well as all the other functionality
-- proposed for projects. These are simply two different axes upon which to
-- organize people.").
--
-- It mirrors a project's board (20261201120000_forum_threads_posts.sql,
-- renamed in 20261204180000_rename_forum_to_projects.sql) with two new
-- tables, each with row-level security on from the moment it is made
-- (engineering rule 2). Separate tables, not the project ones made to hang
-- off either a project or a team: the project tables and their tests stay
-- untouched, and each table keeps a plain foreign key that deletes its
-- threads with their owner.
--
--   team_threads  one thread under one team. Deleting the team deletes its
--                 threads.
--   team_posts    one post in one thread. A thread's first post is its
--                 opening message (`opening`, set by the database). Deleting
--                 the thread deletes its posts.
--
-- Who may do what (core/teamThreads.ts holds the same rules; the database
-- repeats them so a client that went around core still cannot break them):
--   - a signed-in member whose role has "View teams" (team.read, every role
--     to start with) reads every thread and post, and may start a thread
--     (only through team_thread_start) or reply, in their own name. A role
--     without it sees nothing, as on the Team Manager; signed-out visitors
--     nothing;
--   - a member edits only their own post's words;
--   - a reply is deleted by its writer or an admin; the opening post only
--     goes with its thread;
--   - a thread is deleted by an admin, or by its starter while every post in
--     it is theirs.
--
-- Points: starting a thread and replying earn the same two actions as on a
-- project's board, started_a_project_thread and replied_in_a_project_thread
-- (their names say "project"; the points are for the same act of starting or
-- replying). Recorded inside the same save, through public.record_engagement,
-- exactly as the project triggers do: a save the database refused earns
-- nothing; the opening post scores nothing of its own; a service-key write
-- (nobody signed in) is saved unscored.
--
-- Additive only. Safe to re-run.

create table if not exists public.team_threads (
  id         uuid        primary key default gen_random_uuid(),
  team_id    uuid        not null references public.teams (id) on delete cascade,
  title      text        not null check (length(btrim(title, E' \t\n\r\f\x0B')) between 1 and 120),
  created_by uuid        default auth.uid() references auth.users (id) on delete set null,
  tool       text        not null default 'wavecenter' check (length(btrim(tool)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.team_posts (
  id         uuid        primary key default gen_random_uuid(),
  thread_id  uuid        not null references public.team_threads (id) on delete cascade,
  body       text        not null check (length(btrim(body)) > 0 and length(body) <= 10000),
  created_by uuid        default auth.uid() references auth.users (id) on delete set null,
  tool       text        not null default 'wavecenter' check (length(btrim(tool)) > 0),
  opening    boolean     not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.team_threads enable row level security;
alter table public.team_posts enable row level security;

create index if not exists team_threads_team_idx on public.team_threads (team_id);
create index if not exists team_posts_thread_created_idx on public.team_posts (thread_id, created_at);
create unique index if not exists team_posts_one_opening on public.team_posts (thread_id) where opening;

revoke all on public.team_threads, public.team_posts from anon, authenticated;
grant select, delete on public.team_threads, public.team_posts to authenticated;
grant insert (thread_id, body, tool) on public.team_posts to authenticated;
grant update (body, tool) on public.team_posts to authenticated;

drop policy if exists "team_threads: view teams can read" on public.team_threads;
drop policy if exists "team_threads: an admin, or its starter while every post is theirs, deletes it" on public.team_threads;
drop policy if exists "team_posts: view teams can read" on public.team_posts;
drop policy if exists "team_posts: a member posts in their own name" on public.team_posts;
drop policy if exists "team_posts: a member edits their own" on public.team_posts;
drop policy if exists "team_posts: its writer or an admin deletes a reply" on public.team_posts;

create policy "team_threads: view teams can read" on public.team_threads
  for select to authenticated using ((select private.may('team.read')));

create policy "team_threads: an admin, or its starter while every post is theirs, deletes it" on public.team_threads
  for delete to authenticated
  using (
    (select private.may('team.read'))
    and (
      (select private.member_role(auth.uid())) = 'admin'
      or (
        created_by = (select auth.uid())
        and not exists (select 1 from public.team_posts p
                         where p.thread_id = team_threads.id and p.created_by is distinct from (select auth.uid()))
      )
    )
  );

create policy "team_posts: view teams can read" on public.team_posts
  for select to authenticated using ((select private.may('team.read')));

create policy "team_posts: a member posts in their own name" on public.team_posts
  for insert to authenticated
  with check ((select auth.uid()) = created_by and (select private.may('team.read')));

create policy "team_posts: a member edits their own" on public.team_posts
  for update to authenticated
  using ((select auth.uid()) = created_by and (select private.may('team.read')))
  with check ((select auth.uid()) = created_by and (select private.may('team.read')));

create policy "team_posts: its writer or an admin deletes a reply" on public.team_posts
  for delete to authenticated
  using (
    not opening
    and (select private.may('team.read'))
    and (created_by = (select auth.uid()) or (select private.member_role(auth.uid())) = 'admin')
  );

create or replace function public.team_threads_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists team_threads_stamp on public.team_threads;
create trigger team_threads_stamp
  before insert or update on public.team_threads
  for each row execute function public.team_threads_stamp();

create or replace function public.team_posts_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.opening := not exists (select 1 from public.team_posts p where p.thread_id = new.thread_id);
  else
    new.created_at := old.created_at;
    new.thread_id := old.thread_id;
    new.opening := old.opening;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists team_posts_stamp on public.team_posts;
create trigger team_posts_stamp
  before insert or update on public.team_posts
  for each row execute function public.team_posts_stamp();

revoke execute on function public.team_threads_stamp() from public, anon, authenticated;
revoke execute on function public.team_posts_stamp() from public, anon, authenticated;

-- Start a thread and its opening post in one save: the only way a team
-- thread is made. It runs with its owner's rights (members have no insert
-- right on team_threads), so it does its own checks: a signed-in caller whose
-- role may view teams, and the caller written as the starter and the writer.
-- The tables' own checks still hold (a title of 1-120 characters, a body that
-- is not blank and at most 10,000 characters, a team that exists: its foreign
-- key, error 23503), and any refusal undoes both rows.
create or replace function public.team_thread_start(p_team uuid, p_title text, p_body text, p_tool text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me     uuid := auth.uid();
  v_thread uuid;
begin
  if v_me is null then
    raise exception 'Sign in to start a thread.' using errcode = '42501';
  end if;
  if not private.may('team.read') then
    raise exception 'Your role may not see the teams, so it cannot start a team thread.' using errcode = '42501';
  end if;
  insert into public.team_threads (team_id, title, tool, created_by)
  values (p_team, p_title, coalesce(p_tool, 'wavecenter'), v_me)
  returning id into v_thread;
  insert into public.team_posts (thread_id, body, tool, created_by)
  values (v_thread, p_body, coalesce(p_tool, 'wavecenter'), v_me);
  return v_thread;
end;
$$;

revoke execute on function public.team_thread_start(uuid, text, text, text) from public, anon;
grant execute on function public.team_thread_start(uuid, text, text, text) to authenticated;

-- Scoring, as the project board's triggers do it, with the same two actions.
create or replace function public.team_threads_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is not null and new.created_by = auth.uid() then
    perform public.record_engagement(new.created_by, 'started_a_project_thread', new.tool, null);
  end if;
  return null;
end;
$$;

revoke execute on function public.team_threads_score() from public, anon, authenticated;

drop trigger if exists team_threads_score on public.team_threads;
create trigger team_threads_score
  after insert on public.team_threads
  for each row execute function public.team_threads_score();

create or replace function public.team_posts_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.opening and new.created_by is not null and new.created_by = auth.uid() then
    perform public.record_engagement(new.created_by, 'replied_in_a_project_thread', new.tool, null);
  end if;
  return null;
end;
$$;

revoke execute on function public.team_posts_score() from public, anon, authenticated;

drop trigger if exists team_posts_score on public.team_posts;
create trigger team_posts_score
  after insert on public.team_posts
  for each row execute function public.team_posts_score();

notify pgrst, 'reload schema';
