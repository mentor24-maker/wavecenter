"use client";

/**
 * The one question WaveCenter asks before it removes anything (Alphire UX 9.1
 * to 9.3, WC-384). It names the thing and says what goes with it. The red
 * button does it; Cancel, the corner ×, Escape and a click outside change
 * nothing. Keyboard focus stays inside while it is open (the browser's own
 * modal dialog does that) and goes back to the button that opened it when it
 * shuts. While the removal is under way it refuses to close.
 *
 * Show it by rendering it; it opens itself, and tells its owner through
 * `onClose` when it has shut. `onConfirm` returns null when it went ahead, or
 * the plain reason it did not: then the question stays open and says why
 * (engineering rule 6), and the thing is still in place.
 */
import { useEffect, useRef, useState, useTransition, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";
import DialogClose from "./DialogClose";

const UNREACHABLE_REMOVAL = "Could not reach WaveCenter, so nothing was removed. Check your connection and try again.";

export default function ConfirmDialog({
  title,
  confirmLabel,
  children,
  onConfirm,
  onClose,
}: {
  /** The question's heading, also the red button's words, in Title Case: "Delete Task". */
  title: string;
  confirmLabel?: string;
  /** What is being removed, by name, and what goes with it. */
  children: ReactNode;
  onConfirm: () => Promise<string | null>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    // Start on Cancel, the safe choice: a stray Enter never removes anything.
    cancel.current?.focus();
  }, []);

  function close() {
    if (!pending) dialog.current?.close();
  }

  // Escape: refuse while the removal is under way, so its result always lands
  // on a question the member can read.
  // Both events stop here: this question can sit inside another dialog (Delete
  // Meeting inside the day's pop-up), and React would pass them up and shut that too.
  function onCancel(e: SyntheticEvent) {
    e.stopPropagation();
    if (pending) e.preventDefault();
  }

  // Chrome lets a page block Escape only so many times in a row, so also stop
  // the key itself while the removal is under way. The red button disables
  // itself, which moves the keyboard to the page body, so the dialog never
  // hears the key: listen on the document instead.
  useEffect(() => {
    if (!pending) return;
    const stop = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") e.preventDefault();
    };
    document.addEventListener("keydown", stop, true);
    return () => document.removeEventListener("keydown", stop, true);
  }, [pending]);

  // A click counts as outside only when the press began outside the box too:
  // a drag that ends on the margin, or a click on its inside margin, keeps it open.
  const pressedOutside = useRef(false);

  function go() {
    setError(null);
    startTransition(async () => {
      let refused: string | null;
      try {
        refused = await onConfirm();
      } catch {
        refused = UNREACHABLE_REMOVAL;
      }
      if (refused === null) dialog.current?.close();
      // A save's own "nothing was saved ... what you typed is still here" does not fit a removal.
      else setError(/Could not reach WaveCenter/.test(refused) ? UNREACHABLE_REMOVAL : refused);
    });
  }

  return (
    <dialog
      ref={dialog}
      className="confirm-dialog"
      aria-label={title}
      onCancel={onCancel}
      onClose={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onMouseDown={(e) => {
        pressedOutside.current = outsideBox(dialog.current, e);
      }}
      onClick={(e) => {
        if (e.target === dialog.current && pressedOutside.current && outsideBox(dialog.current, e)) close();
      }}
    >
      <DialogClose onClick={close} disabled={pending} />
      <h2>{title}</h2>
      <div className="confirm-words">{children}</div>
      {pending && <p className="note" role="status">Working…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="buttons">
        <button type="button" className="btn btn-danger" disabled={pending} onClick={go}>{confirmLabel ?? title}</button>
        <button type="button" className="btn" ref={cancel} disabled={pending} onClick={close}>Cancel</button>
      </div>
    </dialog>
  );
}

/** True when the pointer is on the backdrop, outside the dialog's box (its margin counts as inside). */
export function outsideBox(dialog: HTMLDialogElement | null, e: MouseEvent): boolean {
  if (!dialog || e.target !== dialog) return false;
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

/**
 * Runs a removal through a screen's own `run` (which shows failures on the
 * page) and hands back the reason when it was refused, so the question can
 * stay open and say why (engineering rule 6). Null means it went ahead.
 */
export async function removalReason<R extends { ok: boolean }>(
  run: (action: () => Promise<R>) => Promise<boolean>,
  action: () => Promise<R>,
): Promise<string | null> {
  let reason: string | null = null;
  const done = await run(async () => {
    const result = await action();
    if (!result.ok) reason = (result as { error?: string }).error ?? null;
    return result;
  });
  if (done) return null;
  // A save's own "nothing was saved ... what you typed is still here" does not fit a removal.
  if (reason === null || /^Could not reach WaveCenter/.test(reason)) return UNREACHABLE_REMOVAL;
  return reason;
}
