-- One page of the website can be WaveCenter's home page (WC-301; Dane,
-- 2026-11-29: "Set up the website manager to allow an given page to be
-- marked as the home page. Then, rather than display the current hard-coded
-- home page, display the page assempled in the website manager." He chose
-- "C" on the ticket: a signed-in member sees the marked page at `/`; a
-- visitor who is not signed in keeps the landing page and its log-in form).
--
--   site_pages.is_home   true on the one page `/` shows to members
--
-- The rules live in core/website.ts (setSiteHomePage); the database repeats
-- them so a client that went around core still cannot break them:
--
--   * at most one home page             a partial unique index
--   * a draft is never the home page    a check: is_home only when published
--   * only a role with Manage website   the update policy from
--     (site.edit) marks one               20261124130000_site_pages_edit.sql,
--                                         and set_site_home_page checks first
--
-- Marking a page as home clears the old one in the same transaction, through
-- set_site_home_page(page): it runs as the caller (security invoker), so
-- row-level security still decides what it may change. Given null, it clears
-- the home page, and `/` goes back to the dashboard.
--
-- Additive only. Every page today is false, so the check and the index hold
-- for every row. Safe to re-run: every statement checks before it creates.

alter table public.site_pages add column if not exists is_home boolean not null default false;

alter table public.site_pages drop constraint if exists site_pages_home_is_published;
alter table public.site_pages add constraint site_pages_home_is_published check (not is_home or is_published);

create unique index if not exists site_pages_one_home on public.site_pages ((true)) where is_home;

grant update (is_home) on public.site_pages to authenticated;

create or replace function public.set_site_home_page(page uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not (select private.may('site.edit')) then
    raise exception 'Only a role with the Manage website permission can choose the home page.' using errcode = '42501';
  end if;
  update public.site_pages set is_home = false where is_home and (page is null or id <> page);
  if page is not null then
    update public.site_pages set is_home = true where id = page and is_published;
    if not found then
      raise exception 'That page was not found, or it is a draft. A draft cannot be the home page.' using errcode = 'P0002';
    end if;
  end if;
  return page;
end;
$$;

revoke execute on function public.set_site_home_page(uuid) from public, anon;
grant execute on function public.set_site_home_page(uuid) to authenticated;

notify pgrst, 'reload schema';
