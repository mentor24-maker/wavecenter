-- Social media links on a member's profile (WC-326, "Add social media
-- settings to the user profile"; Dane, 2026-12-06: "1. A  2. B" = a fixed list
-- of sites, and each link has its own show/hide switch). The rules live in
-- core/socialLinks.ts; the checks below repeat them so a change that went
-- around core still cannot store something core would refuse. Plain-words
-- explanation: docs/DATA_MODEL.md, "Social media links".
--
-- A separate table, not a column on member_profiles: a member has many links,
-- each with its own switch, and the member_profiles save is scored as one
-- action ("changed_profile") that this must not disturb. No points here
-- (a non-goal on the ticket).
--
-- 1. member_social_links: one row per link, the member's own. Row-level
--    security is on from the moment the table exists (engineering rule 2).
-- 2. save_social_links(links, tool): replaces the member's whole list in one
--    step, so a save is all or nothing. Runs as the caller, so row-level
--    security still applies.
-- 3. member_profile(member) now also sends `social_links`: only for a Public
--    profile, and only the links the member switched on. Anonymous and
--    Private profiles never send any.
--
-- Safe to re-run.

create table if not exists public.member_social_links (
  id         uuid        primary key default gen_random_uuid(),
  owner_id   uuid        not null default auth.uid()
                         references auth.users (id) on delete cascade,
  position   integer     not null default 0,
  site       text        not null
                         check (site in ('x', 'instagram', 'facebook', 'linkedin', 'youtube', 'tiktok', 'github', 'mastodon', 'bluesky', 'threads', 'other')),
  url        text        not null
                         check (url ~ '^https://[^[:space:]]+$' and char_length(url) <= 300),
  shown      boolean     not null default false,
  tool       text        not null default 'wavecenter'
                         check (length(btrim(tool)) > 0),
  created_at timestamptz not null default now()
);

create index if not exists member_social_links_owner_idx on public.member_social_links (owner_id, position);

alter table public.member_social_links enable row level security;

revoke all on public.member_social_links from anon, authenticated;
grant select, insert, update, delete on public.member_social_links to authenticated;

drop policy if exists "member_social_links: owner can read"   on public.member_social_links;
drop policy if exists "member_social_links: owner can insert" on public.member_social_links;
drop policy if exists "member_social_links: owner can update" on public.member_social_links;
drop policy if exists "member_social_links: owner can delete" on public.member_social_links;

create policy "member_social_links: owner can read" on public.member_social_links
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "member_social_links: owner can insert" on public.member_social_links
  for insert to authenticated
  with check ((select auth.uid()) = owner_id);

create policy "member_social_links: owner can update" on public.member_social_links
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

create policy "member_social_links: owner can delete" on public.member_social_links
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- At most 20 links a member, however they are written.
create or replace function public.member_social_links_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.member_social_links l where l.owner_id = new.owner_id) >= 20 then
    raise exception 'You can have at most 20 social media links.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists member_social_links_cap on public.member_social_links;
create trigger member_social_links_cap
  before insert on public.member_social_links
  for each row execute function public.member_social_links_cap();

-- Replace the signed-in member's whole list, in the order given, and send back
-- what is now stored.
create or replace function public.save_social_links(links jsonb, tool text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to save your social media links.' using errcode = '42501';
  end if;
  if links is null or jsonb_typeof(links) <> 'array' then
    raise exception 'The social media links must be a list.' using errcode = '22023';
  end if;
  -- One save at a time per member, so two tabs cannot both keep their rows.
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  delete from public.member_social_links where owner_id = auth.uid();
  insert into public.member_social_links (owner_id, position, site, url, shown, tool)
  select auth.uid(), (e.ord - 1)::integer, e.item ->> 'site', e.item ->> 'url',
         coalesce((e.item ->> 'shown')::boolean, false), tool
    from jsonb_array_elements(links) with ordinality as e(item, ord);
  return coalesce((
    select jsonb_agg(jsonb_build_object('site', l.site, 'url', l.url, 'shown', l.shown) order by l.position)
      from public.member_social_links l
     where l.owner_id = auth.uid()
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.save_social_links(jsonb, text) from public, anon;
grant execute on function public.save_social_links(jsonb, text) to authenticated;

create or replace function public.member_profile(member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_visibility text;
  v_avatar text;
  v_name text;
  v_bio text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to see a member''s profile.' using errcode = '42501';
  end if;
  if member is null or not exists (select 1 from auth.users u where u.id = member) then
    return null;
  end if;
  select p.visibility, p.avatar, p.display_name, p.bio
    into v_visibility, v_avatar, v_name, v_bio
    from public.member_profiles p
   where p.owner_id = member;
  v_visibility := coalesce(v_visibility, 'anonymous');
  if v_visibility = 'private' then
    return null;
  end if;
  return jsonb_build_object(
    'avatar', coalesce(v_avatar, 'wave'),
    'display_name', case when v_visibility = 'public' then nullif(btrim(v_name), '') else null end,
    'bio', case when v_visibility = 'public' then nullif(btrim(v_bio), '') else null end
  ) || case when v_visibility = 'public' then jsonb_build_object(
    'social_links', coalesce((
      select jsonb_agg(jsonb_build_object('site', l.site, 'url', l.url) order by l.position)
        from public.member_social_links l
       where l.owner_id = member and l.shown
    ), '[]'::jsonb)
  ) else '{}'::jsonb end;
end;
$$;

revoke execute on function public.member_profile(uuid) from public, anon;
grant execute on function public.member_profile(uuid) to authenticated;

notify pgrst, 'reload schema';
