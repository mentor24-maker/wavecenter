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
import { sendMemberMessage } from "./actions";

const UNREACHABLE = "Could not reach WaveCenter, so nothing was sent. Check your connection and try again.";

export default function MessageButton({ memberId, who }: { memberId: string; who: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  // "sent" and "saved" both mean the message is stored, so the form locks:
  // sending again would store it twice.
  const [message, setMessage] = useState<{ kind: "sent" | "saved" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function open() {
    // Clear an old refusal, but keep a "sent" or "saved" result: if the
    // dialog was shut while sending, reopening is how the admin learns how it
    // went. The fields were emptied when it was stored, so it cannot go twice.
    if (message?.kind === "error") setMessage(null);
    dialog.current?.showModal();
    focusFirstField(dialog.current);
  }

  function close() {
    if (pending) return;
    dialog.current?.close();
    setMessage(null);
  }

  // The browser closes a dialog on Escape by itself. Refuse while a send is
  // under way, so its result always lands on an open form the admin can read.
  function onCancel(e: SyntheticEvent) {
    if (pending) e.preventDefault();
  }

  function send(e: FormEvent) {
    e.preventDefault();
    const problem = messageProblem(subject, body);
    if (problem) {
      setMessage({ kind: "error", text: `Not sent. ${problem}` });
      return;
    }
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await sendMemberMessage(memberId, subject, body);
        if (!result.ok) {
          setMessage({ kind: "error", text: `Not sent. ${result.error}` });
          return;
        }
        // Stored: empty the fields now, so the same message cannot go twice.
        setSubject("");
        setBody("");
        if (result.emailed) setMessage({ kind: "sent", text: `Sent. The message is saved and was emailed to ${who}.` });
        else setMessage({ kind: "saved", text: `The message is saved in WaveCenter, but it was not emailed. ${result.reason}` });
      } catch {
        setMessage({ kind: "error", text: UNREACHABLE });
      }
    });
  }

  const done = message !== null && message.kind !== "error";
  return (
    <>
      <button type="button" className="icon-button" aria-label={`Message ${who}`} title="Message" onClick={open}>
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M3 6h18v12H3zM3 6l9 7 9-7" />
        </svg>
      </button>
      <dialog ref={dialog} className="message-form" aria-label={`Message ${who}`} onCancel={onCancel} onClose={close}>
        <form onSubmit={send}>
          <DialogClose onClick={close} disabled={pending} />
          <h2>Message {who === "yourself" ? "Yourself" : who}</h2>
          <label>
            Subject
            <input type="text" value={subject} maxLength={200} disabled={pending || done} onChange={(e) => setSubject(e.target.value)} />
          </label>
          <label>
            Message
            <textarea rows={6} value={body} maxLength={10000} disabled={pending || done} onChange={(e) => setBody(e.target.value)} />
          </label>
          {pending && <p className="note" role="status">Sending…</p>}
          {message && (
            <p className={message.kind === "sent" ? "note" : "error"} role={message.kind === "sent" ? "status" : "alert"}>{message.text}</p>
          )}
          <div className="buttons">
            {!done && <button className="btn" type="submit" disabled={pending}>Send</button>}
            <button type="button" className="btn" onClick={close} disabled={pending}>{done ? "Close" : "Cancel"}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
