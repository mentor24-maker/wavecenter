-- Votes in the website manager's Poll module (WC-336; Dane: "Add a poll module
-- to the website builder. This will also need to include a results page. After
-- a user takes a poll, then they an see the results of it.").
--
--   site_poll_votes    one row per member per poll (a poll is one module on
--                      one page): the answer chosen and when
--   site_poll_totals   the counts of a published page's polls, never who
--                      voted for what
--
-- The rules live in core/sitePolls.ts; the database repeats them so a client
-- that went around core still cannot break them:
--
--   * a signed-in member adds only their own vote   member_id is not theirs
--                                                   to give
--   * once per poll                                 the primary key
--   * on a published page, for an answer that poll  private.site_poll_has_answer
--     has                                           in the insert policy
--   * nobody changes or deletes a vote              no grant, no policy
--   * a member reads only their own vote            the select policy
--
-- A vote goes with its page or its member. Additive only. Safe to re-run.

create table if not exists public.site_poll_votes (
  page_id    uuid        not null references public.site_pages (id) on delete cascade,
  module_id  text        not null check (module_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  member_id  uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  answer_id  text        not null check (answer_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  tool       text        not null default 'wavecenter' check (length(btrim(tool)) > 0),
  voted_at   timestamptz not null default now(),
  primary key (page_id, module_id, member_id)
);

-- Engineering rule 2: row-level security is on from the moment the table
-- exists. Start from no rights at all and grant only what is used.
alter table public.site_poll_votes enable row level security;

revoke all on public.site_poll_votes from anon, authenticated;
grant select on public.site_poll_votes to authenticated;
grant insert (page_id, module_id, answer_id, tool) on public.site_poll_votes to authenticated;

-- Is `answer` one of the answers of the poll `module` on published page
-- `page`? A section that follows a saved original (WC-212) holds the
-- original's modules, as core's resolveSiteSections reads it.
create or replace function private.site_poll_has_answer(page uuid, module text, answer text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.site_pages p
    cross join lateral jsonb_array_elements(p.layout_sections) as s(section)
    left join public.site_sections o
      on s.section -> 'linked' = 'true'::jsonb and o.id::text = s.section ->> 'savedSectionId'
    where p.id = page
      and p.is_published
      and coalesce(o.section, s.section) -> 'modules'
          @> jsonb_build_array(jsonb_build_object(
               'id', module, 'type', 'poll',
               'settings', jsonb_build_object('answers', jsonb_build_array(jsonb_build_object('id', answer)))))
  );
$$;

revoke execute on function private.site_poll_has_answer(uuid, text, text) from public, anon;
grant execute on function private.site_poll_has_answer(uuid, text, text) to authenticated;

drop policy if exists "site_poll_votes: a member reads their own vote" on public.site_poll_votes;
drop policy if exists "site_poll_votes: a member votes in their own name" on public.site_poll_votes;

create policy "site_poll_votes: a member reads their own vote" on public.site_poll_votes
  for select to authenticated using (member_id = (select auth.uid()));
create policy "site_poll_votes: a member votes in their own name" on public.site_poll_votes
  for insert to authenticated
  with check (member_id = (select auth.uid()) and private.site_poll_has_answer(page_id, module_id, answer_id));

-- The totals, for signed-in members only: counts, never names. Security
-- definer, because a member's own session sees only their own row.
create or replace function public.site_poll_totals(page uuid)
returns table (module_id text, answer_id text, votes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select v.module_id, v.answer_id, count(*)
  from public.site_poll_votes v
  join public.site_pages p on p.id = v.page_id and p.is_published
  where v.page_id = page and auth.uid() is not null
  group by v.module_id, v.answer_id;
$$;

revoke execute on function public.site_poll_totals(uuid) from public, anon;
grant execute on function public.site_poll_totals(uuid) to authenticated;

notify pgrst, 'reload schema';
