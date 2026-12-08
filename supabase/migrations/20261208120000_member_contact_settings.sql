-- Private per-contact settings (WC-342, part of WC-341; Dane, 2026-12-07:
-- each member picks, for each of their contacts, settings that are their
-- own). A contact is every other member, for now. The first setting is a
-- Filter, what reaches me: "Hear a ding when you receive a message from
-- them", off to start. No row means off. A later setting is one more column
-- here, and one more line in the trigger's "did anything change".
--
-- The choices are private: a member reads and writes only the rows they own.
-- The contact cannot read them, and neither can an admin: no policy lets
-- anyone else in.
--
-- Switching a setting earns a granular point ("Changed a contact setting",
-- 1 to start), recorded inside the same save. The engagement never names the
-- contact, so the ledger does not tell who a member listens for.
--
-- Additive only. Safe to re-run.

create table if not exists public.member_contact_settings (
  member_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id      uuid not null references auth.users (id) on delete cascade,
  ding_on_message boolean not null default false,
  tool            text not null check (length(btrim(tool, E' \t\n\r\f\x0B')) > 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (member_id, contact_id),
  constraint member_contact_settings_not_self check (member_id <> contact_id)
);

alter table public.member_contact_settings enable row level security;

drop policy if exists "member_contact_settings: a member reads their own" on public.member_contact_settings;
create policy "member_contact_settings: a member reads their own" on public.member_contact_settings
  for select to authenticated
  using ((select auth.uid()) = member_id);

drop policy if exists "member_contact_settings: a member adds their own" on public.member_contact_settings;
create policy "member_contact_settings: a member adds their own" on public.member_contact_settings
  for insert to authenticated
  with check ((select auth.uid()) = member_id);

drop policy if exists "member_contact_settings: a member changes their own" on public.member_contact_settings;
create policy "member_contact_settings: a member changes their own" on public.member_contact_settings
  for update to authenticated
  using ((select auth.uid()) = member_id)
  with check ((select auth.uid()) = member_id);

-- No delete policy: switching a setting off is an update.

create or replace function public.member_contact_settings_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists member_contact_settings_stamp on public.member_contact_settings;
create trigger member_contact_settings_stamp
  before update on public.member_contact_settings
  for each row execute function public.member_contact_settings_stamp();

insert into public.game_scoring_rules (kind, name, description, criteria, points, position)
select v.kind, v.name, v.description, v.criteria, v.points,
       (select coalesce(max(r.position), 0) from public.game_scoring_rules r) + v.ord
  from (values
  ('changed_a_contact_setting', 'Changed a contact setting', 'Switched one of your private settings for a contact.', 'A setting for a contact is switched. Saving it unchanged does not count.', 1, 1)
  ) as v (kind, name, description, criteria, points, ord)
on conflict (kind) do nothing;

update public.game_scoring_rules
   set effort = 0, value = 0, rarity = 0, farm_risk = 3,
       effort_reason = coalesce(effort_reason, 'One click on a switch.'),
       value_reason = coalesce(value_reason, 'A private setting: it does nothing for anyone else.'),
       rarity_reason = coalesce(rarity_reason, 'Settings can be switched many times a day, once for every contact.'),
       farm_risk_reason = coalesce(farm_risk_reason, 'A switch that flips back and forth, so it loops.')
 where kind = 'changed_a_contact_setting'
   and effort is null and value is null and rarity is null and farm_risk is null;

-- Only the member's own signed-in save counts: a service-key write earns
-- nothing. A first row with the setting off is the same as no row, so it
-- changed nothing.
create or replace function public.member_contact_settings_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid := auth.uid();
  v_before boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_before := old.ding_on_message;
  end if;
  if v_member is not null and new.member_id = v_member and new.ding_on_message is distinct from v_before then
    perform public.record_engagement(v_member, 'changed_a_contact_setting', new.tool, null);
  end if;
  return null;
end;
$$;

revoke execute on function public.member_contact_settings_score() from public, anon, authenticated;

drop trigger if exists member_contact_settings_score on public.member_contact_settings;
create trigger member_contact_settings_score
  after insert or update of ding_on_message on public.member_contact_settings
  for each row execute function public.member_contact_settings_score();

notify pgrst, 'reload schema';
