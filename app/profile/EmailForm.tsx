"use client";

/**
 * "Email address" on the profile page (WC-255): the member's current sign-in
 * address and a way to change it. A change is never called done here:
 * Supabase emails a link to the old and the new address, and the address
 * changes only once both are opened. Until then the form says what it is
 * waiting for, and the page shows the same after a reload (Supabase keeps
 * the waiting address on the account). A failure says so and keeps what was
 * typed (engineering rule 6).
 */
import { useState, useTransition, type FormEvent } from "react";
import { KeptErrors, useMessages, WorkingLine } from "../MessageStrip";
import { changeMyEmail } from "./actions";

const UNREACHABLE =
  "Could not reach WaveCenter, so nothing was changed. Check your connection and try again; what you typed is still here.";

/** What the form says after Supabase accepted the request, from what the account now shows. */
function emailChangeOutcome(asked: string, current: string | null, pending: string | null): { ok: boolean; text: string } {
  if (pending) {
    return {
      ok: true,
      text: `We sent a confirmation link to your old and new addresses. Your email stays ${current ?? "as it is"} until both are clicked.`,
    };
  }
  if (current && current.toLowerCase() === asked.trim().toLowerCase()) {
    return { ok: true, text: `Your email address has changed to ${current}.` };
  }
  return {
    ok: false,
    text: "WaveCenter could not confirm the change was started, so your email may not have changed. Reload the page to see what your account shows.",
  };
}

export default function EmailForm({ current, pending: initialPending }: { current: string | null; pending: string | null }) {
  const [email, setEmail] = useState("");
  const [waitingFor, setWaitingFor] = useState<string | null>(initialPending);
  // Follow the page's own reading of the account after it refreshes
  // (revalidatePath), so a waiting address never goes stale.
  const [seenPending, setSeenPending] = useState<string | null>(initialPending);
  if (initialPending !== seenPending) {
    setSeenPending(initialPending);
    setWaitingFor(initialPending);
  }
  const messages = useMessages();
  const scope = "change-email";
  const [sending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    messages.retry(scope);
    const asked = email;
    const saving = messages.track(scope, "Sending…", async () => {
      try {
        return await changeMyEmail(asked);
      } catch {
        return null;
      }
    });
    startTransition(async () => {
      const result = await saving;
      if (result?.ok) {
        setWaitingFor(result.pending);
        setEmail("");
        const outcome = emailChangeOutcome(asked, result.current ?? current, result.pending);
        if (outcome.ok) messages.success(scope, outcome.text);
        else messages.error(scope, outcome.text);
      } else if (result) {
        messages.error(scope, `Your email address was not changed. ${result.error}`);
      } else {
        messages.error(scope, UNREACHABLE);
      }
    });
  }

  return (
    <form className="stack profile" onSubmit={submit} data-message-scope={scope}>
      <p>
        Your email address: <strong>{current ?? "(none on this account)"}</strong>
      </p>
      <p className="note">
        You sign in with it and WaveCenter delivers your messages to it. Nobody else can see it. Changing it keeps your
        account, tasks, points and messages exactly as they are.
      </p>
      {waitingFor && (
        <p className="note" role="status">
          Waiting for confirmation: <strong>{waitingFor}</strong>. Open the links sent to both addresses to finish.
        </p>
      )}
      <label htmlFor="new-email">New Email Address</label>
      <input
        id="new-email"
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <button className="btn btn-save" type="submit" disabled={sending}>{sending ? "Sending…" : "Change Email"}</button>
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
    </form>
  );
}
