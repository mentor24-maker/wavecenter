-- Meeting invitations are sent, and answered (Dane, 2026-11-29, WC-297,
-- "Email notifications/confirmation of Meetings": "have it send invitations
-- to the email addresses on file for all members invited, except the owner.
-- That email will give the recipient the option to respond accept, decline,
-- or pending, which is stored on the record for the meeting. Also send the
-- same message to the recipients internal WaveCenter inbox."). "The owner"
-- is the member who made the meeting (meetings.created_by).
--
-- Until now an invitation was only recorded. This adds, to
-- public.meeting_invites (row-level security already on since
-- 20261123120000_meetings.sql):
--
--   response      pending (the start), accepted or declined
--   responded_at  when the invitee last changed it; null until then
--   notified_at   when the invitation went to their WaveCenter inbox; null
--                 until then, so nobody is sent the same invitation twice
--
-- Who may do what (core/meetings.ts says the same):
--   * only the invited member sets their own answer, and only the answer
--     (a column grant on response and tool, and a policy on their own row);
--   * the invitation reaches the invitee's inbox only through
--     send_meeting_invitation below, called by a member of the meeting's
--     team, once per invitation, never for the meeting's owner.
--
-- Nothing here is scored (the ticket's non-goal). An invitation is a
-- message in the invitee's inbox, and every message to another member scores
-- `send_a_message_to_another_member` for its sender (messages_score,
-- 20261102144000). So the message carries the meeting it invites to
-- (messages.meeting_id), and messages_score passes over those.
--
-- Additive and safe to re-run: every create checks first.

alter table public.meeting_invites
  add column if not exists response     text        not null default 'pending',
  add column if not exists responded_at timestamptz,
  add column if not exists notified_at  timestamptz;

alter table public.meeting_invites drop constraint if exists meeting_invites_response_check;
alter table public.meeting_invites
  add constraint meeting_invites_response_check check (response in ('pending', 'accepted', 'declined'));

-- Which meeting a message invites to; null for every ordinary message.
-- Deleting the meeting keeps the message in the inbox.
alter table public.messages
  add column if not exists meeting_id uuid references public.meetings (id) on delete set null;

-- The invitee changes their answer and names the tool; nothing else.
grant update (response, tool) on public.meeting_invites to authenticated;

drop policy if exists "meeting_invites: the invitee answers" on public.meeting_invites;
create policy "meeting_invites: the invitee answers" on public.meeting_invites
  for update to authenticated
  using (member_id = (select auth.uid()))
  with check (member_id = (select auth.uid()));

-- Stamp when an answer changed: never what the browser sent.
create or replace function public.meeting_invites_answered()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.response is distinct from old.response then
    new.responded_at := now();
  else
    new.responded_at := old.responded_at;
  end if;
  return new;
end;
$$;

drop trigger if exists meeting_invites_answered on public.meeting_invites;
create trigger meeting_invites_answered before update on public.meeting_invites
  for each row execute function public.meeting_invites_answered();

revoke execute on function public.meeting_invites_answered() from public, anon, authenticated;

-- An invitation to one meeting, put in one invitee's WaveCenter inbox by the
-- signed-in member (who must be on the meeting's team), from them. Core
-- writes the words (core/meetings.ts meetingInvitationText). Hands back the
-- message's id, so the server can then email it the way every message is
-- emailed (message_recipient_email, record_message_email). Refuses the
-- meeting's owner, a member who is not invited, and an invitation already
-- sent.
create or replace function public.send_meeting_invitation(meeting uuid, member uuid, subject text, body text, tool text)
returns table (id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  owner uuid;
  team uuid;
  made uuid;
begin
  if caller is null then
    raise exception 'You are signed out, so no invitation was sent.' using errcode = '42501';
  end if;
  if tool is null or length(btrim(tool, E' \t\n\r\f\x0B')) = 0 then
    raise exception 'Every change must name the tool making it, and none was given.' using errcode = '22023';
  end if;
  select m.created_by, m.team_id into owner, team from public.meetings m where m.id = send_meeting_invitation.meeting;
  if team is null then
    raise exception 'That meeting no longer exists.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.team_members tm where tm.team_id = team and tm.member_id = caller) then
    raise exception 'Only a member of this team can send its meeting invitations.' using errcode = '42501';
  end if;
  if member = owner then
    raise exception 'The meeting''s owner is not sent an invitation.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.meeting_invites i
     where i.meeting_id = send_meeting_invitation.meeting and i.member_id = send_meeting_invitation.member
  ) then
    raise exception 'That member is not invited to this meeting.' using errcode = '22023';
  end if;
  -- Claim the invitation first, so two saves at once cannot both send it.
  update public.meeting_invites i
     set notified_at = now()
   where i.meeting_id = send_meeting_invitation.meeting and i.member_id = send_meeting_invitation.member
     and i.notified_at is null;
  if not found then
    raise exception 'That invitation was already sent.' using errcode = '23505';
  end if;
  if subject is null or length(btrim(subject, E' \t\n\r\f\x0B')) = 0 then
    raise exception 'An invitation needs a subject.' using errcode = '22023';
  end if;
  if body is null or length(btrim(body, E' \t\n\r\f\x0B')) = 0 then
    raise exception 'An invitation needs some text.' using errcode = '22023';
  end if;
  insert into public.messages (sender_id, recipient_id, subject, body, tool, meeting_id)
  values (caller, member, btrim(subject, E' \t\n\r\f\x0B'), btrim(body, E' \t\n\r\f\x0B'), btrim(tool, E' \t\n\r\f\x0B'), send_meeting_invitation.meeting)
  returning messages.id into made;
  return query select made;
end;
$$;

revoke execute on function public.send_meeting_invitation(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.send_meeting_invitation(uuid, uuid, text, text, text) to authenticated;

-- messages_score as before (20261102144000), passing over meeting
-- invitations: nothing about meetings is scored.
create or replace function public.messages_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sender_id <> new.recipient_id and new.meeting_id is null then
    perform public.record_engagement(new.sender_id, 'send_a_message_to_another_member', new.tool, null);
  end if;
  return null;
end;
$$;

revoke execute on function public.messages_score() from public, anon, authenticated;

notify pgrst, 'reload schema';
