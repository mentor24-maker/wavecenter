"use server";

/**
 * The chat window's actions, run on the server through core (startChat,
 * sendChatMessage in core/chat.ts) as the tool `wavecenter`, acting as the
 * signed-in member through their own session, never the service key.
 *
 * Each reports success only after the database confirmed it. Anything else
 * comes back as `{ ok: false, error }` in plain words; the screen shows it
 * and keeps what was typed (engineering rule 6).
 */
import { revalidatePath } from "next/cache";
import { addChatMember, listChats, markChatRead, sendChatMessage, sendChatNotice, startChat, unreadChats } from "../../core/chat.ts";
import { senderName } from "../../core/messages.ts";
import { CoreError, WAVECENTER_TOOL } from "../../core/tool.ts";
import { serviceChatNoticeBook } from "../lib/chatNoticeBook";
import { supabaseChatStore } from "../lib/chatStore";
import { brevoMailer } from "../lib/mailer";
import { supabaseMemberProfileStore } from "../lib/memberProfileStore";
import { currentUser, supabaseForRequest } from "../lib/supabase";

export type ChatStartResult = { ok: true; id: string } | { ok: false; error: string };
/** `notice` is set only when a notice was asked for and did not go out: the message itself was sent. */
export type ChatSendResult = { ok: true; notice?: string } | { ok: false; error: string };
export type ChatAddResult = { ok: true } | { ok: false; error: string };
export type ChatReadResult = { ok: true } | { ok: false; error: string };
export type ChatUnreadResult = { ok: true; chats: number; messages: number; memberId: string } | { ok: false; error: string };

type Signed = { ok: true; store: ReturnType<typeof supabaseChatStore>; memberId: string } | { ok: false; error: string };

async function signedIn(what: string): Promise<Signed> {
  const supabase = await supabaseForRequest();
  if (!supabase) return { ok: false, error: `This copy of WaveCenter has no database settings, so ${what}.` };
  const { user, checkFailed } = await currentUser(supabase);
  if (!user) {
    return {
      ok: false,
      error: checkFailed
        ? `WaveCenter could not check that you are signed in, so ${what}. Try again in a minute.`
        : `You are signed out, so ${what}. Reload the page and log in again.`,
    };
  }
  return { ok: true, store: supabaseChatStore(supabase), memberId: user.id };
}

/**
 * Find or start the signed-in member's chat with `otherMemberIds`: one member
 * (the Members page, the task page's "Chat about this task" panel) or several
 * for a group chat (the Comm picker, WC-252), about task `taskId` if given.
 * Doing it again with the same set of members finds the same chat; a chat
 * about a task and a plain chat between the same members are separate. The
 * database refuses a task the member may not read.
 */
export async function startChatWith(otherMemberIds: string | string[], taskId: string | null = null): Promise<ChatStartResult> {
  try {
    const me = await signedIn("no chat was started");
    if (!me.ok) return me;
    // A server action takes whatever the browser sends: keep only strings.
    const others = Array.isArray(otherMemberIds) ? otherMemberIds.map((id) => (typeof id === "string" ? id : "")) : typeof otherMemberIds === "string" ? otherMemberIds : "";
    const { id } = await startChat(me.store, { memberId: me.memberId, otherMemberIds: others, taskId }, WAVECENTER_TOOL);
    revalidatePath("/comm");
    if (taskId) revalidatePath(`/tasks/${taskId}`);
    return { ok: true, id };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    // The database's own refusal (an unknown member, a task you may not
    // read) is already in plain words: show it.
    const refused = err instanceof Error ? /^The database refused to start the chat: (.+)$/.exec(err.message) : null;
    if (refused) return { ok: false, error: `${refused[1]}` };
    console.error("chat: could not start a chat:", err);
    return { ok: false, error: "Could not start the chat. Nothing was saved; try again." };
  }
}

/**
 * Send `body` in chat `chatId` as the signed-in member. With `sendNotice`
 * (the Sync window's checkbox, WC-325) the other members are then emailed a
 * short notice, with no message text. The message is saved first and never
 * resent; a notice that cannot go out comes back in `notice`, in plain words.
 */
export async function sendChat(chatId: string, body: string, sendNotice = false): Promise<ChatSendResult> {
  let notice: string | undefined;
  try {
    const me = await signedIn("the message was not sent");
    if (!me.ok) return me;
    await sendChatMessage(me.store, { senderId: me.memberId, chatId, body }, WAVECENTER_TOOL);
    if (sendNotice === true) {
      try {
        const supabase = await supabaseForRequest();
        const from = senderName(supabase ? await supabaseMemberProfileStore(supabase, me.memberId).get().catch(() => null) : null);
        const outcome = await sendChatNotice(serviceChatNoticeBook(), brevoMailer(), { chatId, senderId: me.memberId, senderName: from });
        notice = outcome.problem ?? undefined;
      } catch (err) {
        console.error("chat: could not send a notice:", err);
        notice = "Your message was sent, but the notice was not emailed.";
      }
    }
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("chat: could not send a message:", err);
    return { ok: false, error: "Could not send the message. Nothing was saved; try again." };
  }
  revalidatePath("/comm");
  return notice ? { ok: true, notice } : { ok: true };
}

/**
 * Bring member `newMemberId` into chat `chatId`, as the signed-in member
 * (WC-256). Only a member already in the chat may; the database refuses
 * anyone else too (`add_chat_member`). Not scored. A refusal comes back as
 * `{ ok: false }` in plain words, and nobody is added (rule 6).
 */
export async function addToChat(chatId: string, newMemberId: string): Promise<ChatAddResult> {
  try {
    const me = await signedIn("nobody was added");
    if (!me.ok) return me;
    if (typeof chatId !== "string" || typeof newMemberId !== "string") return { ok: false, error: "There is no such member, so nobody was added." };
    // The chat as the member may read it: row-level security hands back only
    // chats they are in, so a chat they are not in is not found here.
    const chat = (await listChats(me.store, me.memberId)).find((c) => c.id === chatId);
    if (!chat) return { ok: false, error: "You are not in that chat, so nobody was added." };
    await addChatMember(me.store, { memberId: me.memberId, chat, newMemberId });
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    const refused = err instanceof Error ? /^The database refused to add the member: (.+)$/.exec(err.message) : null;
    if (refused) return { ok: false, error: refused[1] };
    console.error("chat: could not add a member:", err);
    return { ok: false, error: "Could not add them. Nobody was added; try again." };
  }
  revalidatePath("/comm");
  return { ok: true };
}

/**
 * The signed-in member has read chat `chatId` up to now (WC-176). Marks it
 * for them alone. Not scored. A refusal comes back as `{ ok: false }`.
 */
export async function markChatReadNow(chatId: string): Promise<ChatReadResult> {
  try {
    const me = await signedIn("the chat was not marked read");
    if (!me.ok) return me;
    await markChatRead(me.store, { memberId: me.memberId, chatId });
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("chat: could not mark a chat read:", err);
    return { ok: false, error: "Could not mark the chat read. Try again." };
  }
  return { ok: true };
}

/**
 * How many of the signed-in member's chats have unread messages, for the
 * header's Chat badge; how many unread messages those chats hold, for the
 * tab icon's number (WC-345); and the member's own id, which the badge's live
 * listen filters on. A failed read says so, never 0.
 */
export async function unreadChatCount(): Promise<ChatUnreadResult> {
  try {
    const me = await signedIn("unread chats cannot be counted");
    if (!me.ok) return me;
    const counts = await unreadChats(me.store, me.memberId);
    const messages = [...counts.values()].reduce((sum, n) => sum + n, 0);
    return { ok: true, chats: counts.size, messages, memberId: me.memberId };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("chat: could not count unread chats:", err);
    return { ok: false, error: "Unread chats could not be counted." };
  }
}
