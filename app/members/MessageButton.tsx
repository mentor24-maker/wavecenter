"use client";

/**
 * The Message button in a member's row: an envelope that opens a small form
 * (Subject, Message, Send, Cancel) in a dialog. Send saves the message and
 * emails it, on the server (sendMemberMessage). The form says exactly what
 * happened: sent; saved but not emailed, and why; or not sent at all
 * (engineering rule 6). The member's email address never comes to the
 * browser.
 */
import DialogClose from "../DialogClose";
import { useRef, useState, useTransition, type FormEvent, type SyntheticEvent } from "react";
import { messageProblem } from "../../core/messages.ts";
import { focusFirstField } from "../focusField";
import { DialogStrip, KeptErrors, useMessages, WorkingLine } from "../MessageStrip";
import { sendMemberMessage } from "./actions";

const UNREACHABLE = "Could not reach WaveCenter, so nothing was sent. Check your connection and try again.";

export default function MessageButton({ memberId, who }: { memberId: string; who: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const messages = useMessages();
  const scope = `message:${memberId}`;
  // True once the message is stored (sent, or saved but not emailed), so the
  // form locks: sending again would store it twice.
  const [done, setDone] = useState(false);
  // True while a stored-but-not-emailed notice is the scope's message: opening or closing the pop-up must not wipe it.
  const keepNotice = useRef(false);
  const [isOpen, setIsOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function open() {
    // Clear an old refusal. A result that came while the dialog was shut shows
    // in the page's strip; the fields were emptied when it was stored, so it cannot go twice.
    if (!keepNotice.current) messages.retry(scope);
    // The fields were emptied and locked by an earlier send; a pop-up shut mid-send never got to reset that.
    setDone(false);
    setIsOpen(true);
    dialog.current?.showModal();
    focusFirstField(dialog.current);
  }

  // Close, Cancel and the × only shut the dialog; the clean-up runs once, in onClose.
  function close() {
    if (pending) return;
    dialog.current?.close();
  }

  function onClose() {
    setIsOpen(false);
    // A refusal is cleared; a stored-but-not-emailed notice stays in the strip.
    if (!keepNotice.current) messages.retry(scope);
    setDone(false);
  }

  // The browser closes a dialog on Escape by itself. Refuse while a send is
  // under way, so its result always lands on an open form the admin can read.
  function onCancel(e: SyntheticEvent) {
    if (pending) e.preventDefault();
  }

  function send(e: FormEvent) {
    e.preventDefault();
    // Whatever happens next, the old stored-but-not-emailed notice is replaced by this attempt's result.
    keepNotice.current = false;
    const problem = messageProblem(subject, body);
    if (problem) {
      messages.error(scope, `The message to ${who} was not sent. ${problem}`);
      return;
    }
    messages.retry(scope);
    const saving = messages.track(scope, "Sending…", () => sendMemberMessage(memberId, subject, body));
    startTransition(async () => {
      try {
        const result = await saving;
        if (!result.ok) {
          messages.error(scope, `The message to ${who} was not sent. ${result.error}`);
          return;
        }
        // Stored: empty the fields now, so the same message cannot go twice.
        setSubject("");
        setBody("");
        setDone(true);
        if (result.emailed) {
          messages.success(scope, `The message to ${who} was sent. It is saved and was emailed.`);
          // Nothing is left to do in the form: shut it, and the result closes by itself in the page's strip.
          dialog.current?.close();
        } else {
          keepNotice.current = true;
          messages.error(scope, `The message to ${who} is saved in WaveCenter, but it was not emailed. ${result.reason}`);
        }
      } catch {
        messages.error(scope, UNREACHABLE);
      }
    });
  }

  return (
    <>
      <button type="button" className="icon-button" aria-label={`Message ${who}`} title="Message" onClick={open}>
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M3 6h18v12H3zM3 6l9 7 9-7" />
        </svg>
      </button>
      <dialog ref={dialog} className="message-form" aria-label={`Message ${who}`} onCancel={onCancel} onClose={onClose}>
        <form onSubmit={send}>
          <DialogClose onClick={close} disabled={pending} />
          <h2>Message {who === "yourself" ? "Yourself" : who}</h2>
          {/* The pop-up covers the page strip, so while it is open the strip is drawn here, once. */}
          {isOpen && <DialogStrip />}
          <label>
            Subject
            <input type="text" value={subject} maxLength={200} disabled={pending || done} onChange={(e) => setSubject(e.target.value)} />
          </label>
          <label>
            Message
            <textarea rows={6} value={body} maxLength={10000} disabled={pending || done} onChange={(e) => setBody(e.target.value)} />
          </label>
          <WorkingLine scope={scope} />
          <div className="buttons">
            {!done && <button className="btn" type="submit" disabled={pending}>Send</button>}
            <button type="button" className="btn" onClick={close} disabled={pending}>{done ? "Close" : "Cancel"}</button>
          </div>
        </form>
      </dialog>
      {/* An error that came while the pop-up was open stays beside the button after it shuts. */}
      <KeptErrors scope={scope} />
    </>
  );
}
