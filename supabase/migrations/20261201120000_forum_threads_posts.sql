-- A Forum topic's discussion board (WC-317, Dane, 2026-12-01: "Forums will be
-- associated with specific topics. When the user clicks on a Topic, and then
-- clicks the Discussion panel, they are taken to the discussion board for
-- that topic. We'll start with a basic forum with essential features, and
-- expand from there.").
--
-- Two new tables, each with row-level security on from the moment it is
-- made (engineering rule 2):
--
--   forum_threads  one thread under one topic: a title, who started it, when.
--                  Deleting the topic deletes its threads.
--   forum_posts    one post in one thread, in WaveCenter's rich-text format
--                  (core/richText.ts: plain words, never HTML). A thread's
--                  first post is its opening message (`opening`, set by the
--                  database). Deleting the thread deletes its posts.
--
-- Who may do what (core/forumThreads.ts holds the same rules; the database
-- repeats them so a client that went around core still cannot break them):
--   - every signed-in member reads every thread and post, and may start a
--     thread (only through forum_thread_start) or reply, in their own name;
--     signed-out visitors nothing;
--   - a member edits only their own post's words;
--   - a reply is deleted by its writer or an admin; the opening post only
--     goes with its thread;
--   - a thread is deleted by an admin, or by its starter while every post in
--     it is theirs.
-- Nothing here is scored yet: points for threads and replies are their own
-- ticket.
--
-- forum_thread_start() is the only way to start a thread: it saves the thread
-- and its opening post in one call, so a thread is never left without its
-- opening message. Members have no insert right on forum_threads at all; the
-- function runs with its owner's rights (security definer), refuses a
-- signed-out caller, and writes the caller as the starter and the writer.
--
-- Additive and safe to re-run: every create checks first.

create table if not exists public.forum_threads (
  id         uuid        primary key default gen_random_uuid(),
  topic_id   uuid        not null references public.forum_topics (id) on delete cascade,
  title      text        not null check (length(btrim(title, E' \t\n\r\f\x0B')) between 1 and 120),
  -- Who started it; set by the database to whoever is signed in. Deleting
  -- their account keeps the thread for everyone else.
  created_by uuid        default auth.uid() references auth.users (id) on delete set null,
  tool       text        not null default 'wavecenter' check (length(btrim(tool)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.forum_posts (
  id         uuid        primary key default gen_random_uuid(),
  thread_id  uuid        not null references public.forum_threads (id) on delete cascade,
  -- At most 10,000 characters, the same limit core/forumThreads.ts checks.
  body       text        not null check (length(btrim(body)) > 0 and length(body) <= 10000),
  created_by uuid        default auth.uid() references auth.users (id) on delete set null,
  tool       text        not null default 'wavecenter' check (length(btrim(tool)) > 0),
  -- The thread's opening message: its first post. Set by the database.
  opening    boolean     not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Row-level security in the same step that makes the tables (engineering rule 2).
alter table public.forum_threads enable row level security;
alter table public.forum_posts enable row level security;

create index if not exists forum_threads_topic_idx on public.forum_threads (topic_id);
create index if not exists forum_posts_thread_created_idx on public.forum_posts (thread_id, created_at);
-- At most one opening post per thread.
create unique index if not exists forum_posts_one_opening on public.forum_posts (thread_id) where opening;

-- Start from no rights at all (Supabase's defaults include update, delete and
-- truncate) and grant only what is used. A member names only the columns
-- that are theirs to choose: never the writer, the times or `opening`. An
-- edit changes only a post's words and the tool that changed them; a thread
-- is never changed (its title is fixed for now). A thread is started only
-- through forum_thread_start() below, never by a direct insert, so a member
-- cannot make a thread with no opening message (WC-317 review).
revoke all on public.forum_threads, public.forum_posts from anon, authenticated;
grant select, delete on public.forum_threads, public.forum_posts to authenticated;
grant insert (thread_id, body, tool) on public.forum_posts to authenticated;
grant update (body, tool) on public.forum_posts to authenticated;

drop policy if exists "forum_threads: every member can read" on public.forum_threads;
drop policy if exists "forum_threads: a member starts one in their own name" on public.forum_threads;
drop policy if exists "forum_threads: an admin, or its starter while every post is theirs, deletes it" on public.forum_threads;
drop policy if exists "forum_posts: every member can read" on public.forum_posts;
drop policy if exists "forum_posts: a member posts in their own name" on public.forum_posts;
drop policy if exists "forum_posts: a member edits their own" on public.forum_posts;
drop policy if exists "forum_posts: its writer or an admin deletes a reply" on public.forum_posts;

create policy "forum_threads: every member can read" on public.forum_threads
  for select to authenticated using (true);

create policy "forum_threads: an admin, or its starter while every post is theirs, deletes it" on public.forum_threads
  for delete to authenticated
  using (
    (select private.member_role(auth.uid())) = 'admin'
    or (
      created_by = (select auth.uid())
      and not exists (select 1 from public.forum_posts p
                       where p.thread_id = forum_threads.id and p.created_by is distinct from (select auth.uid()))
    )
  );

create policy "forum_posts: every member can read" on public.forum_posts
  for select to authenticated using (true);

create policy "forum_posts: a member posts in their own name" on public.forum_posts
  for insert to authenticated
  with check ((select auth.uid()) = created_by);

create policy "forum_posts: a member edits their own" on public.forum_posts
  for update to authenticated
  using ((select auth.uid()) = created_by)
  with check ((select auth.uid()) = created_by);

create policy "forum_posts: its writer or an admin deletes a reply" on public.forum_posts
  for delete to authenticated
  using (
    not opening
    and (created_by = (select auth.uid()) or (select private.member_role(auth.uid())) = 'admin')
  );

-- The times are the database's own, never the caller's.
create or replace function public.forum_threads_stamp()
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

drop trigger if exists forum_threads_stamp on public.forum_threads;
create trigger forum_threads_stamp
  before insert or update on public.forum_threads
  for each row execute function public.forum_threads_stamp();

-- A post's times, and whether it opens its thread: the first post in a
-- thread does, and only that one. A post never moves thread or changes
-- whether it opens it.
create or replace function public.forum_posts_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.opening := not exists (select 1 from public.forum_posts p where p.thread_id = new.thread_id);
  else
    new.created_at := old.created_at;
    new.thread_id := old.thread_id;
    new.opening := old.opening;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists forum_posts_stamp on public.forum_posts;
create trigger forum_posts_stamp
  before insert or update on public.forum_posts
  for each row execute function public.forum_posts_stamp();

revoke execute on function public.forum_threads_stamp() from public, anon, authenticated;
revoke execute on function public.forum_posts_stamp() from public, anon, authenticated;

-- Start a thread and its opening post in one save: the only way a thread is
-- made. It runs with its owner's rights (members have no insert right on
-- forum_threads), so it does its own checks: a signed-in caller, and the
-- caller written as the starter and the writer. The tables' own checks still
-- hold (a title of 1-120 characters, a body that is not blank and at most
-- 10,000 characters, a topic that exists: its foreign key, error 23503), and
-- any refusal undoes both rows.
create or replace function public.forum_thread_start(p_topic uuid, p_title text, p_body text, p_tool text)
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
  insert into public.forum_threads (topic_id, title, tool, created_by)
  values (p_topic, p_title, coalesce(p_tool, 'wavecenter'), v_me)
  returning id into v_thread;
  insert into public.forum_posts (thread_id, body, tool, created_by)
  values (v_thread, p_body, coalesce(p_tool, 'wavecenter'), v_me);
  return v_thread;
end;
$$;

revoke execute on function public.forum_thread_start(uuid, text, text, text) from public, anon;
grant execute on function public.forum_thread_start(uuid, text, text, text) to authenticated;

notify pgrst, 'reload schema';
