"use client";

/**
 * The pop-up for one text cell of the Game Manager: a large text box with
 * Save and Cancel. It opens when it is shown and tells its row when it shuts.
 * `onSave` returns null when the text was taken, or the plain reason it was
 * not; on a refusal the box stays open with what was typed (engineering
 * rule 6). Cancel, Escape and the backdrop change nothing.
 */
import DialogClose from "../../DialogClose";
import { focusFirstField } from "../../focusField";
import { useHoldEscape } from "../../holdEscape";
import { Field } from "../../Field";
import { DialogStrip, useMessages, WorkingLine } from "../../MessageStrip";
import { useEffect, useRef, useState, useTransition, type FormEvent, type SyntheticEvent } from "react";

export default function TextDialog({
  title,
  value,
  maxLength,
  saveLabel = "Save",
  onSave,
  onClose,
}: {
  title: string;
  value: string;
  maxLength?: number;
  saveLabel?: string;
  onSave: (text: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(value);
  const messages = useMessages();
  const scope = "text-dialog";
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    focusFirstField(dialog.current);
  }, []);

  function close() {
    if (!pending) dialog.current?.close();
  }

  // The browser shuts a dialog on Escape by itself. Refuse while a save is
  // under way, so its result always lands on a box the admin can read.
  function onCancel(e: SyntheticEvent) {
    if (pending) e.preventDefault();
  }
  // A third Escape would get past that, so hold the key itself during the save.
  useHoldEscape(pending);

  function save(e: FormEvent) {
    e.preventDefault();
    messages.retry(scope);
    const saving = messages.track(scope, "Saving…", () => onSave(text));
    startTransition(async () => {
      const refused = await saving;
      if (refused === null) dialog.current?.close();
      else messages.error(scope, refused);
    });
  }

  return (
    <dialog ref={dialog} className="text-dialog" aria-label={title} onCancel={onCancel} onClose={() => { messages.retry(scope); onClose(); }}>
      <form onSubmit={save} noValidate>
        <DialogClose onClick={close} disabled={pending} />
        <h2>{title}</h2>
        {/* The pop-up covers the page strip, so its result is drawn here, once. */}
        <DialogStrip />
        <Field label="Text">
          <textarea
            className="w-long"
            rows={14}
            value={text}
            maxLength={maxLength}
            readOnly={pending}
            onChange={(e) => {
              setText(e.target.value);
              messages.retry(scope);
            }}
          />
        </Field>
        {maxLength !== undefined && (
          <p className="note">{text.length} of {maxLength} characters</p>
        )}
        <WorkingLine scope={scope} />
        <div className="buttons">
          <button className="btn btn-save" type="submit" disabled={pending}>{saveLabel}</button>
          <button type="button" className="btn" onClick={close} disabled={pending}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}
