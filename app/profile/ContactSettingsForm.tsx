"use client";

/**
 * "Your contacts" on /profile (WC-343): pick another member, then switch
 * their settings, which are private to you. The switch saves as soon as it is
 * clicked and moves only to what the server reports the database holds, so a
 * failed save never looks saved (engineering rule 6). Beside the ding, a
 * button plays the bell, and says if the browser will not (WC-344).
 */
import { useState, useTransition } from "react";
import { playBell } from "../lib/bell";
import { KeptErrors, useMessages, WorkingLine } from "../MessageStrip";
import { saveMyContactDing } from "./actions";

const UNREACHABLE =
  "Could not reach WaveCenter, so the setting may not have saved. Check your connection and reload the page to see what is saved.";

export default function ContactSettingsForm({ contacts, dingOn }: { contacts: { id: string; name: string }[]; dingOn: string[] }) {
  const [on, setOn] = useState(() => new Set(dingOn));
  const [contactId, setContactId] = useState("");
  const messages = useMessages();
  const scope = "contact-ding";
  const [pending, startTransition] = useTransition();
  const [bellProblem, setBellProblem] = useState<string | null>(null);

  async function tryBell() {
    setBellProblem(null);
    const rang = await playBell();
    if (rang === "blocked") setBellProblem("Your browser blocked the bell. Allow sound for this site, then try again.");
    if (rang === "failed") setBellProblem("This browser could not play the bell.");
  }

  const show = (id: string, value: boolean) =>
    setOn((before) => {
      const next = new Set(before);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });

  function switchDing(value: boolean) {
    const id = contactId;
    messages.retry(scope);
    const saving = messages.track(scope, "Saving…", async () => {
      try {
        return await saveMyContactDing(id, value);
      } catch {
        return null;
      }
    });
    startTransition(async () => {
      const result = await saving;
      if (result?.ok) {
        show(id, result.dingOnMessage);
        messages.success(scope, "The ding setting was saved.");
      } else if (result) {
        if (result.saved !== null) show(id, result.saved);
        messages.error(scope, `The ding setting was not saved. ${result.error}`);
      } else {
        messages.error(scope, UNREACHABLE);
      }
    });
  }

  return (
    <div className="stack" data-message-scope={scope}>
      <p className="note">These settings are yours alone. Your contacts cannot see them.</p>
      <label htmlFor="contact-pick">Contact</label>
      <select
        id="contact-pick"
        value={contactId}
        disabled={pending}
        onChange={(e) => {
          setContactId(e.target.value);
          messages.retry(scope);
        }}
      >
        <option value="">Choose a contact…</option>
        {contacts.map((c) => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select>
      {contactId && (
        <fieldset>
          <legend>Filters</legend>
          <label className="choice">
            <input type="checkbox" checked={on.has(contactId)} disabled={pending} onChange={(e) => switchDing(e.target.checked)} />
            <span>Hear a Ding When You Receive a Message from Them</span>
          </label>
          <p className="note">
            The bell rings for their chat messages while WaveCenter is open. Browsers block sound until you have clicked
            on the page, so after opening or reloading WaveCenter, click anywhere once.
          </p>
          <button className="btn" type="button" onClick={tryBell}>Play the Bell</button>
          {bellProblem && <p className="error" role="alert">{bellProblem}</p>}
        </fieldset>
      )}
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
    </div>
  );
}
