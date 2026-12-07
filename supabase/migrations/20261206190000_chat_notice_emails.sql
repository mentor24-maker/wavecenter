-- "Send Notice" on a Sync chat message (WC-325): the sender may ask for the
-- other members of the chat to be emailed a short notice. The server looks
-- their addresses up itself with the service key (engineering rule 3), through
-- chat_member_emails below, which no member's session may call.
--
-- It answers only when `sender` is a member of the chat, so even the server
-- cannot use it as a general address lookup, and it returns the addresses of
-- the OTHER members only. Each call is recorded in chat_notices, and one
-- member may have at most 20 emails an hour in all (chat notices plus emailed
-- messages), the same limit as message_recipient_email; past that it refuses
-- with the code WC429 and the chat message stays sent.
-- Safe to re-run.

create table if not exists public.chat_notices (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.chats (id) on delete cascade,
  sender_id  uuid not null references auth.users (id) on delete cascade,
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
begin
  if not exists (select 1 from public.chat_members cm where cm.chat_id = chat and cm.member_id = sender) then
    return;
  end if;
  select (select count(*) from public.chat_notices n where n.sender_id = sender and n.created_at > now() - interval '1 hour')
       + (select count(*) from public.messages m where m.sender_id = sender and m.created_at > now() - interval '1 hour')
    into recent;
  if recent >= 20 then
    raise exception 'You have sent 20 emails in the last hour, so this notice was not emailed. Your chat message was sent; try again later.'
      using errcode = 'WC429';
  end if;
  insert into public.chat_notices (chat_id, sender_id) values (chat, sender);
  return query
    select u.email::text
      from public.chat_members cm
      join auth.users u on u.id = cm.member_id
     where cm.chat_id = chat and cm.member_id <> sender and u.email is not null;
end;
$$;

revoke execute on function public.chat_member_emails(uuid, uuid) from public, anon, authenticated;
grant execute on function public.chat_member_emails(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
