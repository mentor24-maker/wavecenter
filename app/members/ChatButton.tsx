"use client";

/**
 * The Chat button in a member's row: a speech bubble that finds or starts
 * your chat with them (startChatWith, on the server) and opens it at
 * `/comm/<id>` (Comm, Sync mode). Clicking it again opens the same chat. A failure says why
 * in the message strip, naming the member, and opens nothing (engineering rule 6).
 */
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { startChatWith } from "../comm/actions";
import { KeptErrors, useMessages } from "../MessageStrip";

const UNREACHABLE = "Could not reach WaveCenter, so no chat was started. Check your connection and try again.";

export default function ChatButton({ memberId, who }: { memberId: string; who: string }) {
  const router = useRouter();
  const messages = useMessages();
  const scope = `chat:${memberId}`;
  const [pending, startTransition] = useTransition();

  function open() {
    messages.retry(scope);
    startTransition(async () => {
      try {
        const result = await startChatWith(memberId);
        if (!result.ok) {
          messages.error(scope, `Chat with ${who} was not started. ${result.error}`);
          return;
        }
        router.push(`/comm/${result.id}`);
      } catch {
        messages.error(scope, `Chat with ${who} was not started. ${UNREACHABLE}`);
      }
    });
  }

  return (
    <>
      <button type="button" data-message-scope={scope} className="icon-button" aria-label={`Chat with ${who}`} title="Chat" onClick={open} disabled={pending}>
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 5h16v11H9l-5 4z" />
        </svg>
      </button>
      <KeptErrors scope={scope} />
    </>
  );
}
