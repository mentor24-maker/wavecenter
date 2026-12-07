-- "Send Notice" on a Sync chat message (WC-325): the sender may ask for the
-- other members of the chat to be emailed a short notice. The server looks
-- their addresses up itself with the service key (engineering rule 3), through
-- chat_member_emails below, which no member's session may call.
--
-- It answers only when `sender` is a member of the chat, so even the server
-- cannot use it as a general address lookup, and it returns the addresses of
-- the OTHER members only. Each call is recorded in chat_notices, and one
-- member may have at most 20 emails an hour in all (chat notices plus emailed
-- messages), counted per email address, not per notice, and shared both ways
-- with message_recipient_email (remade below to count notices too); past that
-- it refuses with the code WC429 and the chat message stays sent.
-- Safe to re-run.

create table if not exists public.chat_notices (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.chats (id) on delete cascade,
  sender_id  uuid not null references auth.users (id) on delete cascade,
  recipients int  not null check (recipients > 0),
  created_at timestamptz not null default now()
);

-- Row-level security in the same step that makes the table (engineering rule 2).
-- No policy and no grant: only the service role (through the function) reaches it.
alter table public.chat_notices enable row level security;
revoke all on public.chat_notices from anon, authenticated;

create index if not exists chat_notices_sender_created on public.chat_notices (sender_id, created_at);

create or replace function public.chat_member_emails(chat uuid, sender uuid)
returns setof text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  recent int;
  addresses text[];
begin
  if not exists (select 1 from public.chat_members cm where cm.chat_id = chat and cm.member_id = sender) then
    return;
  end if;
  -- One call at a time per sender, so parallel notices cannot all count the
  -- same total before any of them has recorded its own emails.
  perform pg_advisory_xact_lock(hashtext(sender::text));
  select coalesce(array_agg(u.email::text), '{}')
    into addresses
    from public.chat_members cm
    join auth.users u on u.id = cm.member_id
   where cm.chat_id = chat and cm.member_id <> sender and u.email is not null;
  if coalesce(array_length(addresses, 1), 0) = 0 then
    return;
  end if;
  select (select coalesce(sum(n.recipients), 0) from public.chat_notices n where n.sender_id = sender and n.created_at > now() - interval '1 hour')
       + (select count(*) from public.messages m where m.sender_id = sender and m.created_at > now() - interval '1 hour')
    into recent;
  if recent + array_length(addresses, 1) > 20 then
    raise exception 'This notice would take you past 20 emails in the last hour, so it was not emailed. Your chat message was sent; try again later.'
      using errcode = 'WC429';
  end if;
  insert into public.chat_notices (chat_id, sender_id, recipients) values (chat, sender, array_length(addresses, 1));
  return query select unnest(addresses);
end;
$$;

revoke execute on function public.chat_member_emails(uuid, uuid) from public, anon, authenticated;
grant execute on function public.chat_member_emails(uuid, uuid) to service_role;

-- The Message form's lookup, remade to count chat notices too, so the two
-- share one 20-an-hour allowance (otherwise notices never used up the Message
-- form's). Otherwise exactly as in 20261101150000_email_every_message.sql.
create or replace function public.message_recipient_email(message uuid, sender uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  address text;
begin
  select u.email::text into address
    from public.messages m
    join auth.users u on u.id = m.recipient_id
   where m.id = message and m.sender_id = sender and m.email_status = 'pending';
  if address is null then
    return null;
  end if;
  if (select count(*) from public.messages m
       where m.sender_id = sender and m.id <> message and m.created_at > now() - interval '1 hour')
     + (select coalesce(sum(n.recipients), 0) from public.chat_notices n
         where n.sender_id = sender and n.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'You have sent 20 emails in the last hour, so this one was not emailed. It is saved in WaveCenter; try again later.'
      using errcode = 'WC429';
  end if;
  return address;
end;
$$;

revoke execute on function public.message_recipient_email(uuid, uuid) from public, anon, authenticated;
grant execute on function public.message_recipient_email(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
