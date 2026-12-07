/**
 * The app's `ChatNoticeBook` (core/chat.ts): where the server finds the other
 * members' email addresses for a chat's "Send Notice" (WC-325). Like
 * messageAddressBook.ts it asks with the service key, never through a
 * member's session, so no member can collect another's address. The
 * database's `chat_member_emails` answers only when the sender is in the chat
 * and counts toward the hourly email limit (code WC429).
 *
 * Server only (engineering rule 3). Plain HTTPS to Supabase (rule 11).
 */
import "server-only";
import type { ChatNoticeBook } from "../../core/chat.ts";
import { CoreError } from "../../core/tool.ts";

/** The notice book, or null when this copy of WaveCenter has no service key. */
export function serviceChatNoticeBook(): ChatNoticeBook | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return {
    async otherMemberEmails(chatId, senderId) {
      let res: Response;
      try {
        res = await fetch(`${url}/rest/v1/rpc/chat_member_emails`, {
          method: "POST",
          headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ chat: chatId, sender: senderId }),
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        });
      } catch (err) {
        console.error("chat: the notice address lookup could not reach the database:", err);
        throw new Error("The address lookup could not reach the database.");
      }
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        const refusal = (() => {
          try {
            return JSON.parse(detail) as { code?: string; message?: string };
          } catch {
            return null;
          }
        })();
        if (refusal?.code === "WC429" && refusal.message) throw new CoreError(refusal.message);
        console.error(`chat: the notice address lookup was refused: HTTP ${res.status} ${detail.slice(0, 300)}`);
        throw new Error(`The address lookup was refused (HTTP ${res.status}).`);
      }
      const list: unknown = await res.json();
      return Array.isArray(list) ? list.filter((e): e is string => typeof e === "string" && e !== "") : [];
    },
  };
}
