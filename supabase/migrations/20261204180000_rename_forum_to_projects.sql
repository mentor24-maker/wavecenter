-- Rename the forum's database names to projects (WC-324, slice 3 of 3; Dane
-- on WC-322: "Rename Forum menu item to Projects ... Change that in every
-- url, variable, etc.", then "C" and "slices").
--
-- Slice 1 (WC-322) renamed the menu item and slice 2 (WC-323) called each
-- Topic a Project on screen and in code. This slice renames what the
-- database calls them, so nothing in it says "forum" any more:
--
--   forum_topics         -> projects
--   forum_tags           -> project_tags
--   forum_threads        -> project_threads
--   forum_posts          -> project_posts
--   forum_topic_tags     -> project_tag_links
--   forum_tag_relations  -> project_tag_relations
--
-- The four scoring actions are renamed too, and every point already earned
-- goes with them:
--
--   added_a_forum_topic        -> added_a_project
--   added_a_forum_tag          -> added_a_project_tag
--   started_a_forum_thread     -> started_a_project_thread
--   replied_in_a_forum_thread  -> replied_in_a_project_thread
--
-- Everything is renamed IN PLACE (alter ... rename), never dropped and
-- recreated, so every row, foreign key, grant and row-level security switch
-- stays exactly as it was. The columns named topic_id keep their name; a
-- later ticket may rename them.
--
-- A rule's key (its `kind`) is what earned points point at
-- (engagements.kind) and what members' votes point at
-- (scoring_rule_votes.kind). Both are foreign keys, so for this one
-- statement they follow a changed key (on update cascade), then go back
-- exactly as they were. One transaction: if anything fails nothing changes.
-- No earned point is lost or counted twice: the number of engagements per
-- kind is checked before and after, and the migration stops if they differ.
--
-- Past migration files keep their old names; they ran once and are history.
-- Safe to re-run: every step checks that the old name is still there.

-- 1. The six tables ---------------------------------------------------------
do $$
declare
  m text[];
  pairs text[][] := array[
    ['forum_topic_tags', 'project_tag_links'],
    ['forum_tag_relations', 'project_tag_relations'],
    ['forum_topics', 'projects'],
    ['forum_tags', 'project_tags'],
    ['forum_threads', 'project_threads'],
    ['forum_posts', 'project_posts']
  ];
begin
  foreach m slice 1 in array pairs loop
    if to_regclass('public.' || m[1]) is not null and to_regclass('public.' || m[2]) is null then
      execute format('alter table public.%I rename to %I', m[1], m[2]);
    end if;
  end loop;
end $$;

-- 2. Constraints, indexes, triggers and policies named after the tables ------
-- Each keeps its meaning and only swaps the old table-name prefix for the new
-- one. (A constraint's own index is renamed with it.) Policies are named
-- "<table>: <what it allows>", so the prefix before the colon is swapped too.
do $$
declare
  r record;
  new_name text;
  prefixes text[][] := array[
    ['forum_topic_tags', 'project_tag_links'],
    ['forum_tag_relations', 'project_tag_relations'],
    ['forum_topics', 'projects'],
    ['forum_tags', 'project_tags'],
    ['forum_threads', 'project_threads'],
    ['forum_posts', 'project_posts']
  ];
  p text[];
begin
  for r in
    select c.conrelid::regclass::text as tbl, c.conname as name
      from pg_constraint c
     where c.conrelid in ('public.project_tag_links'::regclass, 'public.project_tag_relations'::regclass,
                          'public.projects'::regclass, 'public.project_tags'::regclass,
                          'public.project_threads'::regclass, 'public.project_posts'::regclass)
       and c.conname like 'forum\_%'
  loop
    new_name := r.name;
    foreach p slice 1 in array prefixes loop
      if left(r.name, length(p[1])) = p[1] then new_name := p[2] || substr(r.name, length(p[1]) + 1); exit; end if;
    end loop;
    execute format('alter table %s rename constraint %I to %I', r.tbl, r.name, new_name);
  end loop;

  for r in
    select i.indexname as name
      from pg_indexes i
     where i.schemaname = 'public' and i.indexname like 'forum\_%'
  loop
    new_name := r.name;
    foreach p slice 1 in array prefixes loop
      if left(r.name, length(p[1])) = p[1] then new_name := p[2] || substr(r.name, length(p[1]) + 1); exit; end if;
    end loop;
    -- forum_threads_topic_idx -> project_threads_topic_idx; forum_topics_*_idx -> projects_*_idx
    execute format('alter index public.%I rename to %I', r.name, new_name);
  end loop;

  for r in
    select t.tgrelid::regclass::text as tbl, t.tgname as name
      from pg_trigger t
     where not t.tgisinternal and t.tgname like 'forum\_%'
  loop
    new_name := r.name;
    foreach p slice 1 in array prefixes loop
      if left(r.name, length(p[1])) = p[1] then new_name := p[2] || substr(r.name, length(p[1]) + 1); exit; end if;
    end loop;
    execute format('alter trigger %I on %s rename to %I', r.name, r.tbl, new_name);
  end loop;

  for r in
    select s.schemaname || '.' || s.tablename as tbl, s.policyname as name
      from pg_policies s
     where s.schemaname = 'public' and s.policyname like 'forum\_%'
  loop
    new_name := r.name;
    foreach p slice 1 in array prefixes loop
      if left(r.name, length(p[1]) + 1) = p[1] || ':' then new_name := p[2] || substr(r.name, length(p[1]) + 1); exit; end if;
    end loop;
    execute format('alter policy %I on %s rename to %I', r.name, r.tbl, new_name);
  end loop;
end $$;

-- 3. The functions ----------------------------------------------------------
-- Renamed first (a rename keeps each function's grants, its search_path and
-- every trigger that runs it), then each is replaced with the same body
-- naming the new tables, functions and actions.
do $$ begin if to_regprocedure('public.forum_entry_stamp()') is not null then alter function public.forum_entry_stamp() rename to project_entry_stamp; end if; end $$;
do $$ begin if to_regprocedure('public.forum_topic_before_write()') is not null then alter function public.forum_topic_before_write() rename to project_before_write; end if; end $$;
do $$ begin if to_regprocedure('public.forum_topic_slug_from(text)') is not null then alter function public.forum_topic_slug_from(text) rename to project_slug_from; end if; end $$;
do $$ begin if to_regprocedure('public.forum_topic_unique_slug(text, uuid)') is not null then alter function public.forum_topic_unique_slug(text, uuid) rename to project_unique_slug; end if; end $$;
do $$ begin if to_regprocedure('public.forum_tag_before_write()') is not null then alter function public.forum_tag_before_write() rename to project_tag_before_write; end if; end $$;
do $$ begin if to_regprocedure('public.forum_tag_slug_from(text)') is not null then alter function public.forum_tag_slug_from(text) rename to project_tag_slug_from; end if; end $$;
do $$ begin if to_regprocedure('public.forum_tag_unique_slug(text, uuid)') is not null then alter function public.forum_tag_unique_slug(text, uuid) rename to project_tag_unique_slug; end if; end $$;
do $$ begin if to_regprocedure('public.forum_tag_relation_stamp()') is not null then alter function public.forum_tag_relation_stamp() rename to project_tag_relation_stamp; end if; end $$;
do $$ begin if to_regprocedure('public.forum_tag_save(uuid, text, text, text, text, uuid[])') is not null then alter function public.forum_tag_save(uuid, text, text, text, text, uuid[]) rename to project_tag_save; end if; end $$;
do $$ begin if to_regprocedure('public.forum_topics_score()') is not null then alter function public.forum_topics_score() rename to projects_score; end if; end $$;
do $$ begin if to_regprocedure('public.forum_tags_score()') is not null then alter function public.forum_tags_score() rename to project_tags_score; end if; end $$;
do $$ begin if to_regprocedure('public.forum_topic_tag_stamp()') is not null then alter function public.forum_topic_tag_stamp() rename to project_tag_link_stamp; end if; end $$;
do $$ begin if to_regprocedure('public.forum_threads_stamp()') is not null then alter function public.forum_threads_stamp() rename to project_threads_stamp; end if; end $$;
do $$ begin if to_regprocedure('public.forum_posts_stamp()') is not null then alter function public.forum_posts_stamp() rename to project_posts_stamp; end if; end $$;
do $$ begin if to_regprocedure('public.forum_thread_start(uuid, text, text, text)') is not null then alter function public.forum_thread_start(uuid, text, text, text) rename to project_thread_start; end if; end $$;
do $$ begin if to_regprocedure('public.forum_threads_score()') is not null then alter function public.forum_threads_score() rename to project_threads_score; end if; end $$;
do $$ begin if to_regprocedure('public.forum_posts_score()') is not null then alter function public.forum_posts_score() rename to project_posts_score; end if; end $$;

create or replace function public.project_entry_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.created_at := now();
  return new;
end;
$function$;

create or replace function public.project_posts_score()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not new.opening and new.created_by is not null and new.created_by = auth.uid() then
    perform public.record_engagement(new.created_by, 'replied_in_a_project_thread', new.tool, null);
  end if;
  return null;
end;
$function$;

create or replace function public.project_posts_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.opening := not exists (select 1 from public.project_posts p where p.thread_id = new.thread_id);
  else
    new.created_at := old.created_at;
    new.thread_id := old.thread_id;
    new.opening := old.opening;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function public.project_tag_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.slug is null or btrim(new.slug) = '' then
    new.slug := public.project_tag_unique_slug(public.project_tag_slug_from(new.name), new.id);
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function public.project_tag_relation_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.created_at := now();
  return new;
end;
$function$;

create or replace function public.project_tag_save(p_id uuid, p_name text, p_slug text, p_description text, p_details text, p_related uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  update public.project_tags
     set name = p_name, slug = p_slug, description = p_description, details = p_details
   where id = p_id;
  if not found then
    raise exception 'The tag was not saved: it may have been deleted, or you may not be allowed to change it.'
      using errcode = 'no_data_found';
  end if;

  delete from public.project_tag_relations where tag_id = p_id or related_tag_id = p_id;

  insert into public.project_tag_relations (tag_id, related_tag_id)
  select distinct
         case when r.id < p_id then r.id else p_id end,
         case when r.id < p_id then p_id else r.id end
    from unnest(coalesce(p_related, '{}'::uuid[])) as r(id);
end;
$function$;

create or replace function public.project_tag_slug_from(name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    nullif(rtrim(left(btrim(regexp_replace(lower(coalesce(name, '')), '[^a-z0-9]+', '-', 'g'), '-'), 80), '-'), ''),
    'tag');
$function$;

create or replace function public.project_tag_unique_slug(base text, self uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  candidate text := base;
  n int := 1;
begin
  while exists (select 1 from public.project_tags t where t.slug = candidate and t.id is distinct from self) loop
    n := n + 1;
    candidate := rtrim(left(base, 80 - length('-' || n)), '-') || '-' || n;
  end loop;
  return candidate;
end;
$function$;

create or replace function public.project_tags_score()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_member uuid := auth.uid();
begin
  if v_member is not null and new.created_by is not distinct from v_member then
    perform public.record_engagement(v_member, 'added_a_project_tag', new.tool, null);
  end if;
  return null;
end;
$function$;

create or replace function public.project_thread_start(p_topic uuid, p_title text, p_body text, p_tool text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me     uuid := auth.uid();
  v_thread uuid;
begin
  if v_me is null then
    raise exception 'Sign in to start a thread.' using errcode = '42501';
  end if;
  insert into public.project_threads (topic_id, title, tool, created_by)
  values (p_topic, p_title, coalesce(p_tool, 'wavecenter'), v_me)
  returning id into v_thread;
  insert into public.project_posts (thread_id, body, tool, created_by)
  values (v_thread, p_body, coalesce(p_tool, 'wavecenter'), v_me);
  return v_thread;
end;
$function$;

create or replace function public.project_threads_score()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.created_by is not null and new.created_by = auth.uid() then
    perform public.record_engagement(new.created_by, 'started_a_project_thread', new.tool, null);
  end if;
  return null;
end;
$function$;

create or replace function public.project_threads_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function public.project_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.slug is null or btrim(new.slug) = '' then
    new.slug := public.project_unique_slug(public.project_slug_from(new.name), new.id);
  end if;

  if new.parent_id is not null and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
    perform pg_advisory_xact_lock(hashtext('public.projects.parent_id'));
    if new.parent_id = new.id or exists (
      with recursive up(id) as (
        select t.parent_id from public.projects t where t.id = new.parent_id
        union
        select t.parent_id from public.projects t join up on t.id = up.id
      )
      select 1 from up where up.id = new.id
    ) then
      raise exception 'A topic cannot sit under itself or under one of its own sub-topics.'
        using errcode = 'check_violation';
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function public.project_slug_from(name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    nullif(rtrim(left(btrim(regexp_replace(lower(coalesce(name, '')), '[^a-z0-9]+', '-', 'g'), '-'), 80), '-'), ''),
    'topic');
$function$;

create or replace function public.project_tag_link_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.created_at := now();
  return new;
end;
$function$;

create or replace function public.project_unique_slug(base text, self uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  candidate text := base;
  n int := 1;
begin
  while exists (select 1 from public.projects t where t.slug = candidate and t.id is distinct from self) loop
    n := n + 1;
    candidate := rtrim(left(base, 80 - length('-' || n)), '-') || '-' || n;
  end loop;
  return candidate;
end;
$function$;

create or replace function public.projects_score()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_member uuid := auth.uid();
begin
  if v_member is not null and new.created_by is not distinct from v_member then
    perform public.record_engagement(v_member, 'added_a_project', new.tool, null);
  end if;
  return null;
end;
$function$;

-- 4. The four scoring actions and every point already earned ----------------
-- Before: how many engagements each of the four kinds has earned.
create temporary table wc324_before on commit drop as
  select kind, count(*)::int as n
    from public.engagements
   where kind in ('added_a_forum_topic', 'added_a_forum_tag', 'started_a_forum_thread', 'replied_in_a_forum_thread')
   group by kind;

-- Let the two tables that point at a rule's key follow a changed key, for
-- this step only.
alter table public.engagements drop constraint engagements_kind_fkey;
alter table public.engagements
  add constraint engagements_kind_fkey foreign key (kind) references public.game_scoring_rules (kind) on update cascade;
alter table public.scoring_rule_votes drop constraint scoring_rule_votes_kind_fkey;
alter table public.scoring_rule_votes
  add constraint scoring_rule_votes_kind_fkey foreign key (kind) references public.game_scoring_rules (kind) on update cascade on delete cascade;

-- The cascade would stamp every vote on these four rules as changed today
-- (the scoring_rule_votes_touch trigger), so it is switched off for the four
-- updates and back on straight after. Votes per kind are counted before and
-- after, like the engagements.
create temporary table wc324_votes_before on commit drop as
  select kind, count(*)::int as n, max(updated_at) as latest
    from public.scoring_rule_votes
   where kind in ('added_a_forum_topic', 'added_a_forum_tag', 'started_a_forum_thread', 'replied_in_a_forum_thread')
   group by kind;

alter table public.scoring_rule_votes disable trigger scoring_rule_votes_touch;

-- The new key, and the new words only where an admin has not already
-- changed them from what the migrations seeded.
update public.game_scoring_rules set
  kind = 'added_a_project',
  name = case when name = 'Added a forum topic' then 'Added a project' else name end,
  description = case when description = 'Added a topic for members to discuss on the Forum.' then 'Added a project for members to discuss on Projects.' else description end,
  criteria = case when criteria = 'A new topic is saved on the Forum.' then 'A new project is saved on Projects.' else criteria end,
  value_reason = case when value_reason = 'Adds a subject the other members read and discuss on the Forum.' then 'Adds a subject the other members read and discuss on Projects.' else value_reason end
where kind = 'added_a_forum_topic';

update public.game_scoring_rules set
  kind = 'added_a_project_tag',
  name = case when name = 'Added a forum tag' then 'Added a project tag' else name end,
  description = case when description = 'Added a tag for sorting the Forum''s discussions.' then 'Added a tag for sorting the discussions on Projects.' else description end,
  criteria = case when criteria = 'A new tag is saved on the Forum.' then 'A new tag is saved on Projects.' else criteria end,
  value_reason = case when value_reason = 'Adds a label for sorting the Forum, but tags are only listed for now, not yet attached to projects.' or value_reason = 'Adds a label for sorting the Forum, but tags are only listed for now, not yet attached to topics.' then 'Adds a label for sorting Projects, but tags are only listed for now, not yet attached to projects.' else value_reason end
where kind = 'added_a_forum_tag';

update public.game_scoring_rules set
  kind = 'started_a_project_thread',
  name = case when name = 'Started a forum thread' then 'Started a project thread' else name end,
  description = case when description = 'Started a new thread on a Forum topic''s discussion board.' then 'Started a new thread on a project''s discussion board.' else description end
where kind = 'started_a_forum_thread';

update public.game_scoring_rules set
  kind = 'replied_in_a_project_thread',
  name = case when name = 'Replied in a forum thread' then 'Replied in a project thread' else name end,
  description = case when description = 'Posted a reply in a thread on a Forum topic''s discussion board.' then 'Posted a reply in a thread on a project''s discussion board.' else description end
where kind = 'replied_in_a_forum_thread';

alter table public.scoring_rule_votes enable trigger scoring_rule_votes_touch;

-- Put both foreign keys back exactly as they were.
alter table public.engagements drop constraint engagements_kind_fkey;
alter table public.engagements
  add constraint engagements_kind_fkey foreign key (kind) references public.game_scoring_rules (kind);
alter table public.scoring_rule_votes drop constraint scoring_rule_votes_kind_fkey;
alter table public.scoring_rule_votes
  add constraint scoring_rule_votes_kind_fkey foreign key (kind) references public.game_scoring_rules (kind) on delete cascade;

-- After: the same counts under the new keys, and nothing left under the old.
do $$
declare
  r record;
  now_n int;
begin
  for r in select * from wc324_before loop
    select count(*) into now_n from public.engagements
     where kind = case r.kind
                    when 'added_a_forum_topic' then 'added_a_project'
                    when 'added_a_forum_tag' then 'added_a_project_tag'
                    when 'started_a_forum_thread' then 'started_a_project_thread'
                    else 'replied_in_a_project_thread' end;
    if now_n <> r.n then
      raise exception 'Renaming the forum scoring actions changed the earned points for % (% before, % after). Nothing was changed.', r.kind, r.n, now_n;
    end if;
  end loop;
  for r in select * from wc324_votes_before loop
    select count(*) into now_n from public.scoring_rule_votes
     where kind = case r.kind
                    when 'added_a_forum_topic' then 'added_a_project'
                    when 'added_a_forum_tag' then 'added_a_project_tag'
                    when 'started_a_forum_thread' then 'started_a_project_thread'
                    else 'replied_in_a_project_thread' end;
    if now_n <> r.n then
      raise exception 'Renaming the forum scoring actions changed the votes for % (% before, % after). Nothing was changed.', r.kind, r.n, now_n;
    end if;
    if exists (select 1 from public.scoring_rule_votes v
                where v.kind = case r.kind
                    when 'added_a_forum_topic' then 'added_a_project'
                    when 'added_a_forum_tag' then 'added_a_project_tag'
                    when 'started_a_forum_thread' then 'started_a_project_thread'
                    else 'replied_in_a_project_thread' end
                  and v.updated_at > r.latest) then
      raise exception 'Renaming the forum scoring actions restamped votes for %. Nothing was changed.', r.kind;
    end if;
  end loop;
  if exists (select 1 from public.engagements where kind in ('added_a_forum_topic', 'added_a_forum_tag', 'started_a_forum_thread', 'replied_in_a_forum_thread'))
     or exists (select 1 from public.scoring_rule_votes where kind in ('added_a_forum_topic', 'added_a_forum_tag', 'started_a_forum_thread', 'replied_in_a_forum_thread'))
     or exists (select 1 from public.game_scoring_rules where kind in ('added_a_forum_topic', 'added_a_forum_tag', 'started_a_forum_thread', 'replied_in_a_forum_thread')) then
    raise exception 'Some forum scoring actions were left under their old keys. Nothing was changed.';
  end if;
end $$;

notify pgrst, 'reload schema';
