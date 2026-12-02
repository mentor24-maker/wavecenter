-- Starting a forum thread and replying earn points (WC-318; Dane on WC-317,
-- 2026-12-01, picking option B "also give points for starting a thread and
-- for replying": "Good call. I was thinking it goes without saying. Game
-- layer is fundamental."). Two new actions go on Game > Manage, each worth
-- 1 point to start, with their four factors and a reason for each
-- (docs/GRANULAR_SCORING_ALGORITHM.md):
--
--   started_a_forum_thread     Started a forum thread     a new thread is saved
--   replied_in_a_forum_thread  Replied in a forum thread  a reply is saved
--
-- The board itself is 20261201120000_forum_threads_posts.sql (WC-317).
--
-- Each is recorded inside the same save as the thread or the reply, through
-- the ledger's own write function (public.record_engagement), so if the
-- engagement cannot be written the post is not saved either: one
-- transaction. A write the database refused (row-level security, a blank
-- message, a thread that is gone) saves nothing, so it fires nothing and
-- earns nothing.
--
-- Who is credited:
--   - Starting a thread credits its starter: created_by, which
--     forum_thread_start() writes as auth.uid(). A thread saved with the
--     service key (nobody signed in) is saved unscored, rather than failing.
--   - A reply credits its writer: created_by, which defaults to auth.uid()
--     and which row-level security holds to the member signed in. A
--     service-key insert is saved unscored.
--   - The opening post is part of starting the thread (forum_thread_start
--     saves both together), so it scores nothing of its own: a new thread
--     earns one point, not two. Only a post with opening = false (set by
--     forum_posts_stamp, before this runs) is a reply.
--
-- The tool: each row names its own (new.tool).
--
-- Editing and deleting a post or a thread earn nothing yet.
--
-- No new table. Additive only. Safe to re-run: every statement checks before
-- it creates, and the factors and reasons are written only where none are.

insert into public.game_scoring_rules (kind, name, description, criteria, points, position)
select v.kind, v.name, v.description, v.criteria, v.points,
       (select coalesce(max(r.position), 0) from public.game_scoring_rules r) + v.ord
  from (values
  ('started_a_forum_thread', 'Started a forum thread', 'Started a new thread on a Forum topic''s discussion board.', 'A new thread is saved with its opening message.', 1, 1),
  ('replied_in_a_forum_thread', 'Replied in a forum thread', 'Posted a reply in a thread on a Forum topic''s discussion board.', 'A reply is saved in a thread. The opening message counts as starting the thread, not as a reply.', 1, 2)
  ) as v (kind, name, description, criteria, points, ord)
on conflict (kind) do nothing;

-- Their factors and reasons, as the document gives them. Only a row with no
-- factors yet is filled, and each reason only where an admin has not written
-- one, so an admin's own scores and reasons are never overwritten.
update public.game_scoring_rules
   set effort = 1, value = 2, rarity = 1, farm_risk = 3,
       effort_reason = coalesce(effort_reason, 'A title and an opening message: a short form, under a minute.'),
       value_reason = coalesce(value_reason, 'Opens a discussion the other members read and reply to on the topic''s board.'),
       rarity_reason = coalesce(rarity_reason, 'New threads are started a few times a week, not many times a day.'),
       farm_risk_reason = coalesce(farm_risk_reason, 'Its starter can delete it while nobody else has replied, so start-and-delete loops.')
 where kind = 'started_a_forum_thread'
   and effort is null and value is null and rarity is null and farm_risk is null;

update public.game_scoring_rules
   set effort = 1, value = 2, rarity = 0, farm_risk = 3,
       effort_reason = coalesce(effort_reason, 'A few words: under a minute.'),
       value_reason = coalesce(value_reason, 'The other members read it in the thread.'),
       rarity_reason = coalesce(rarity_reason, 'Members can reply many times a day.'),
       farm_risk_reason = coalesce(farm_risk_reason, 'Its writer can delete it, so reply-and-delete loops.')
 where kind = 'replied_in_a_forum_thread'
   and effort is null and value is null and rarity is null and farm_risk is null;

create or replace function public.forum_threads_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is not null and new.created_by = auth.uid() then
    perform public.record_engagement(new.created_by, 'started_a_forum_thread', new.tool, null);
  end if;
  return null;
end;
$$;

revoke execute on function public.forum_threads_score() from public, anon, authenticated;

drop trigger if exists forum_threads_score on public.forum_threads;
create trigger forum_threads_score
  after insert on public.forum_threads
  for each row execute function public.forum_threads_score();

create or replace function public.forum_posts_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.opening and new.created_by is not null and new.created_by = auth.uid() then
    perform public.record_engagement(new.created_by, 'replied_in_a_forum_thread', new.tool, null);
  end if;
  return null;
end;
$$;

revoke execute on function public.forum_posts_score() from public, anon, authenticated;

drop trigger if exists forum_posts_score on public.forum_posts;
create trigger forum_posts_score
  after insert on public.forum_posts
  for each row execute function public.forum_posts_score();

notify pgrst, 'reload schema';
