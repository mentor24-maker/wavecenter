"use client";

/**
 * The header's Comm link (it said Chat until WC-234), with the number of chats that have a message
 * waiting (WC-176: "Members cannot tell when a chat message is waiting: show
 * unread count"). Hidden at 0, "9+" above 9 (core/chat.ts `unreadBadge`).
 *
 * Live: on every WaveCenter page it listens, through the one live helper
 * (app/lib/realtimeClient.ts), for chat messages other members send, and
 * counts again when one arrives. Row-level security means it only hears
 * about chats this member is in. It also counts again the moment an open
 * chat is marked read (`CHAT_UNREAD_EVENT`), and every time the listen becomes
 * live, so nothing sent while it was connecting is missed.
 *
 * The count is asked of the server (`unreadChatCount`), which reads it
 * through the member's own session. A count that could not be read shows
 * "?" with the reason, never 0 (rule 7). While live updates are paused the
 * badge keeps its last number; the chat window says when it is paused.
 *
 * The bell (WC-344) hangs on the same listen: a new message from a contact
 * whose ding is on rings once (app/lib/bell.ts). The setting is asked of the
 * server as each message arrives (`checkContactDing`), and only a message
 * that arrives live is asked about, so old unread ones never ring. Settings
 * that cannot be read, or a browser that blocks the sound, are said beside
 * the link. A click or key press unlocks the sound (`unlockBell`), and takes
 * down the "blocked" line only if that worked. A message from a contact whose
 * ding is off leaves the line as it is.
 *
 * The browser tab's icon follows the same answers (WC-345): a red circle with
 * the number of unread messages (not chats), and the plain icon at 0 or when
 * they could not be counted (app/lib/faviconBadge.ts).
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { unreadBadge } from "../core/chat.ts";
import { unreadChatCount } from "./comm/actions";
import { CHAT_UNREAD_EVENT } from "./comm/chatView";
import { playBell, unlockBell } from "./lib/bell";
import { keepFavicon, leaveFavicon, showUnreadOnFavicon } from "./lib/faviconBadge";
import { listenToTable, type LiveSettings } from "./lib/realtimeClient";
import { checkContactDing } from "./profile/actions";

/** Messages already handled, kept across pages so none rings twice. */
const heard = new Set<string>();

const BLOCKED = "A message arrived, but your browser blocked the bell. Click anywhere on the page so the next one can ring.";

/** The gestures a browser counts as the member asking for sound. A finger counts when it lifts. */
const GESTURES = ["click", "keydown", "touchend"] as const;

/**
 * Ring for a new message if its sender's ding is on. Returns the problem to
 * say on screen, null if it rang, or undefined if there was nothing to ring.
 */
async function ding(senderId: string): Promise<string | null | undefined> {
  const check = await checkContactDing(senderId).catch(() => ({ ok: false as const, error: "WaveCenter could not be reached." }));
  if (!check.ok) return `A message arrived, but the bell could not check whether to ring. ${check.error}`;
  if (!check.ring) return undefined;
  const rang = await playBell();
  if (rang === "blocked") return BLOCKED;
  if (rang === "failed") return "A message arrived, but this browser could not play the bell.";
  return null;
}

type Count = { state: "loading" } | { state: "ok"; chats: number; messages: number } | { state: "failed"; error: string };

export default function ChatLink({ liveUrl, liveKey }: { liveUrl: string | null; liveKey: string | null }) {
  const [count, setCount] = useState<Count>({ state: "loading" });
  const [me, setMe] = useState<string | null>(null);
  const asking = useRef(0);
  const [bellProblem, setBellProblem] = useState<string | null>(null);
  const dings = useRef(0);
  const said = useRef(0);

  useEffect(() => {
    const gesture = () => {
      void unlockBell().then((unlocked) => {
        if (unlocked) setBellProblem((problem) => (problem === BLOCKED ? null : problem));
      });
    };
    // Capture, so a control that stops the event still counts.
    GESTURES.forEach((type) => document.addEventListener(type, gesture, true));
    return () => GESTURES.forEach((type) => document.removeEventListener(type, gesture, true));
  }, []);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      const mine = ++asking.current;
      unreadChatCount()
        .then((r) => {
          // Only the newest answer counts: an older one arriving late is stale.
          if (gone || mine !== asking.current) return;
          if (r.ok) {
            setCount({ state: "ok", chats: r.chats, messages: r.messages });
            setMe(r.memberId);
          } else {
            setCount({ state: "failed", error: r.error });
          }
        })
        .catch(() => {
          if (!gone && mine === asking.current) setCount({ state: "failed", error: "Could not reach WaveCenter to count unread chats." });
        });
    };
    // Several changes close together count once.
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(ask, 300);
    };
    ask();
    window.addEventListener(CHAT_UNREAD_EVENT, soon);
    return () => {
      gone = true;
      clearTimeout(timer);
      window.removeEventListener(CHAT_UNREAD_EVENT, soon);
    };
  }, []);

  // While the first count is being asked, the icon is left as the last page had it.
  useEffect(() => {
    if (count.state !== "loading") showUnreadOnFavicon(count.state === "ok" ? count.messages : 0);
  }, [count]);
  useEffect(() => {
    keepFavicon();
    return leaveFavicon;
  }, []);

  // Listen once the member is known: the filter needs their id. The listen
  // follows these strings only, so a page reload does not rejoin it.
  useEffect(() => {
    if (!me) return;
    const settings: LiveSettings = liveUrl && liveKey ? { url: liveUrl, anonKey: liveKey } : null;
    if (!settings) return;
    const soon = () => window.dispatchEvent(new Event(CHAT_UNREAD_EVENT));
    const stop = listenToTable(settings, {
      table: "chat_messages",
      // Messages from anyone else, in any chat this member is in.
      filter: `sender_id=neq.${me}`,
      onChange: (change) => {
        if (change.eventType !== "INSERT") return;
        soon();
        const { id, sender_id: sender } = change.new;
        if (typeof id !== "string" || typeof sender !== "string" || heard.has(id)) return;
        heard.add(id);
        const mine = ++dings.current;
        void ding(sender).then((problem) => {
          // A ding that is off says nothing, and an older ring arriving late is stale.
          if (problem === undefined || mine < said.current) return;
          said.current = mine;
          setBellProblem(problem);
        });
      },
      onState: (state) => {
        if (state === "live") soon();
      },
    });
    return stop;
  }, [me, liveUrl, liveKey]);

  const badge = count.state === "ok" ? unreadBadge(count.chats) : null;
  const label =
    count.state === "failed"
      ? `Comm (unread chats could not be counted: ${count.error})`
      : count.state === "ok" && badge
        ? `Comm, ${count.chats} ${count.chats === 1 ? "chat" : "chats"} with unread messages`
        : undefined;
  return (
    <>
      <Link href="/comm" className="quiet chat-link" aria-label={label} title={count.state === "failed" ? count.error : undefined}>
        Comm
        {badge && <span className="unread-badge" aria-hidden="true">{badge}</span>}
        {count.state === "failed" && <span className="unread-badge unknown" aria-hidden="true">?</span>}
      </Link>
      {bellProblem && <span className="bell-problem" role="alert">{bellProblem}</span>}
    </>
  );
}
