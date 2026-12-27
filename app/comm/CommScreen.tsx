import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { listChatMessages, listChats, unreadChats, type Chat, type ChatMessage } from "../../core/chat.ts";
import { mayOpenAdmin } from "../../core/members.ts";
import { AVATARS } from "../../core/profiles.ts";
import { chatTaskTitles, latestChatMessages, supabaseChatStore } from "../lib/chatStore";
import { headerPoints, type HeaderPoints } from "../lib/engagementStore";
import { headerName } from "../lib/memberProfileStore";
import { listMembers, myRole } from "../lib/memberRoleStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest, supabaseSettings } from "../lib/supabase";
import { shownName } from "../members/memberView";
import { MessageProvider } from "../MessageStrip";
import SiteHeader from "../SiteHeader";
import ChatWindow, { type OpenChat } from "./ChatWindow";
import { CHAT_ID, SOMEONE, chatList, chatPartnerOptions, chatPeople, chatTopic } from "./chatView";
import { COMM_MODES, commHref, type CommMode } from "./commMode";
import { loadMessaging } from "./messageList";
import Messaging from "./Messaging";
import TitleRow from "../TitleRow";

type Read<T> = { value: T; error: null } | { value: null; error: string };

async function read<T>(load: () => Promise<T>): Promise<Read<T>> {
  try {
    return { value: await load(), error: null };
  } catch (err) {
    return { value: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Comm (WC-234): one panel for talking to other members, with a Sync / Async
 * switch (Dane: "one main comm panel ... a toggle that switches between
 * synchronous (sync) and asynchronous (async) modes"). Shared by `/comm` and
 * `/comm/<id>`; the mode is in the address (commMode.ts).
 *
 * Sync is the chat window (Dane, 2026-11-12: "two WaveCenter users could
 * chat with each other in real-time in a dedicated window"): on the left,
 * the member's chats, newest activity first; on the right, the open chat's
 * messages and the send box. The window (ChatWindow.tsx) listens live and
 * reloads this page's data when a message arrives, so a message shows once,
 * in its place. On top of the chat area, a contact selector (WC-235) offers
 * every other member, by the name their profile shows, to open or start a
 * chat with without going to the Members page first.
 *
 * Async is Messages (Messaging.tsx, which lived on Your profile until
 * Dane's "C" on this ticket): the messages the member sent or received, with
 * Send Message and Reply through the same server action as the Members
 * page, so a message saves, emails and scores the same way.
 *
 * Everything is read through the member's own session, so row-level
 * security keeps every chat and message private to the members in it; this
 * screen adds no access of its own. Every empty or failed part says why
 * (rule 7). Signed-out visitors are sent to sign in.
 */
export default async function CommScreen({ mode, openId }: { mode: CommMode; openId: string | null }) {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };
  if (supabase && !user && !checkFailed) redirect("/sign-in");

  if (!supabase || !user) {
    return (
      <Shell mode={mode}>
        <p className="error" role="alert">
          {!supabase ? `This copy of WaveCenter has no database settings, so there are no ${mode === "async" ? "messages" : "chats"} to show.` : SIGN_IN_CHECK_FAILED}
        </p>
      </Shell>
    );
  }

  if (mode === "async") {
    const [name, role, points] = await Promise.all([headerName(supabase, user), read(() => myRole(supabase, user.id)), headerPoints(supabase, user.id)]);
    const messaging = await loadMessaging(supabase, user.id, role);
    return (
      <Shell mode={mode} name={name} isAdmin={role.error === null && mayOpenAdmin(role.value)} points={points}>
        <Messaging {...messaging} />
      </Shell>
    );
  }

  const store = supabaseChatStore(supabase);
  const [name, role, points, chats, members] = await Promise.all([
    headerName(supabase, user),
    read(() => myRole(supabase, user.id)),
    headerPoints(supabase, user.id),
    read(() => listChats(store, user.id)),
    read(() => listMembers(supabase)),
  ]);
  const isAdmin = role.error === null && mayOpenAdmin(role.value);

  if (chats.error !== null) {
    return (
      <Shell mode={mode} name={name} isAdmin={isAdmin} points={points}>
        <p className="error" role="alert">Your chats could not be loaded: {chats.error}. Nothing has been lost; try reloading the page.</p>
      </Shell>
    );
  }

  // Names and avatars as each member's profile lets others see them. If the
  // member list cannot be read, chats still show, under a plain name.
  const people = new Map((members.value ?? []).map((m) => [m.memberId, m]));
  const who = (id: string | null) => {
    const m = id ? people.get(id) : undefined;
    return {
      name: m ? shownName(m) : SOMEONE,
      symbol: (m && AVATARS.find((a) => a.id === m.avatar)?.symbol) || "👤",
    };
  };

  // The titles of the tasks chats are about. If they cannot be read, a chat
  // still shows, labelled "a task", still linked.
  const [latest, titleRead, unread] = await Promise.all([
    read(() => latestChatMessages(supabase, chats.value.map((c) => c.id))),
    read(() => chatTaskTitles(supabase, chats.value)),
    read(() => unreadChats(store, user.id)),
  ]);
  const titles = titleRead.value ?? new Map<string, string>();
  const list = chatList(chats.value, latest.value ?? new Map<string, ChatMessage>(), user.id, who, titles, unread.value ?? new Map<string, number>());

  let open: OpenChat | null = null;
  let openProblem: string | null = null;
  if (openId) {
    const chat: Chat | undefined = CHAT_ID.test(openId) ? chats.value.find((c) => c.id === openId) : undefined;
    if (!chat) {
      openProblem = "This chat was not found. It may not exist, or you may not be in it.";
    } else {
      const messages = await read(() => listChatMessages(store, user.id, chat));
      const people = chatPeople(chat, user.id, who);
      open = {
        id: chat.id,
        topic: chatTopic(chat, titles),
        otherName: people.otherName,
        otherSymbol: people.otherSymbol,
        group: people.group,
        senderNames: people.names,
        memberIds: [...chat.memberIds],
        messages: messages.value ?? [],
        error: messages.error,
      };
    }
  }

  return (
    <Shell mode={mode} name={name} isAdmin={isAdmin} points={points}>
      {members.error !== null && (
        <p className="note" role="status">Members&apos; names could not be loaded ({members.error}), so chats show &quot;{SOMEONE}&quot;. Try reloading the page.</p>
      )}
      {titleRead.error !== null && (
        <p className="note" role="status">The titles of the tasks your chats are about could not be loaded ({titleRead.error}), so they show as &quot;a task&quot;. Try reloading the page.</p>
      )}
      {latest.error !== null && (
        <p className="error" role="alert">The last message of each chat could not be loaded: {latest.error}. Nothing has been lost; try reloading the page.</p>
      )}
      {unread.error !== null && (
        <p className="note" role="status">Which chats have unread messages could not be loaded ({unread.error}), so none show as unread. Try reloading the page.</p>
      )}
      <ChatWindow
        me={user.id}
        chats={list}
        open={open}
        openProblem={openProblem}
        openId={openId}
        live={liveSettings()}
        partners={chatPartnerOptions((members.value ?? []).map((m) => ({ memberId: m.memberId, name: shownName(m) })), user.id)}
        partnersError={members.error}
      />
    </Shell>
  );
}

/**
 * What the window needs to listen live: the project address and the public
 * anon key, read per request, never baked in at build (rule 4). Never the
 * service key (rule 3).
 */
function liveSettings() {
  const settings = supabaseSettings();
  return "missing" in settings ? null : { url: settings.url, anonKey: settings.anonKey };
}

/** The page around either mode: the header, the heading, and the Sync / Async switch with one line on what the current mode is for. */
function Shell({ mode, name, isAdmin, points, children }: { mode: CommMode; name?: string; isAdmin?: boolean; points?: HeaderPoints; children: ReactNode }) {
  const current = COMM_MODES.find((m) => m.mode === mode) ?? COMM_MODES[0];
  return (
    <>
      <SiteHeader name={name} isAdmin={isAdmin} points={points} />
      <MessageProvider>
      <main className="chat-page">
        <TitleRow title="Comm" description={current.help} />
        <nav className="tabs" aria-label="Comm mode">
          {COMM_MODES.map((m) => (
            <Link key={m.mode} href={commHref(m.mode)} aria-current={m.mode === mode ? "page" : undefined}>
              {m.label}
            </Link>
          ))}
        </nav>
        {children}
      </main>
      </MessageProvider>
    </>
  );
}
