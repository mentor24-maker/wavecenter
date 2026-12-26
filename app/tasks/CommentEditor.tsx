"use client";

/**
 * The box a comment is written or edited in: a text box with a small toolbar
 * for bold, italic, bulleted and numbered lists and links, and a Preview that
 * shows the comment as it will look in the thread. The toolbar only types
 * the marks of core/richText.ts into the box, so what is saved is always
 * plain words.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MAX_COMMENT_LENGTH } from "../../core/comments.ts";
import { applyFormat, applyLink, insertAtCursor, type RichFormat, type TextEdit } from "../../core/richText.ts";
import EmojiPicker from "../comm/EmojiPicker";
import DialogClose from "../DialogClose";
import { outsideBox } from "../ConfirmDialog";
import { focusFirstField } from "../focusField";
import RichText from "./RichText";

const BUTTONS: { format: RichFormat; label: string; title: string; shown: ReactNode }[] = [
  { format: "bold", label: "Bold", title: "Bold (Ctrl or ⌘ + B)", shown: <strong>B</strong> },
  { format: "italic", label: "Italic", title: "Italic (Ctrl or ⌘ + I)", shown: <em>I</em> },
  { format: "bullets", label: "Bulleted List", title: "Bulleted List", shown: "• List" },
  { format: "numbers", label: "Numbered List", title: "Numbered List", shown: "1. List" },
];

export default function CommentEditor({
  label,
  visibleLabel,
  value,
  onChange,
  placeholder,
  autoFocus,
  maxLength = MAX_COMMENT_LENGTH,
  disabled = false,
  emojis = false,
}: {
  label: string;
  /** The words drawn above the box (Alphire UX 6.1), for a box with no heading of its own. */
  visibleLabel?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** The most the box holds: a comment's limit unless the words are for something else. */
  maxLength?: number;
  /** While true (a save is running), the box and its toolbar take no changes. */
  disabled?: boolean;
  /** Offer the emoji picker in the toolbar (Comm's Async messages). */
  emojis?: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const [problem, setProblem] = useState("");

  // Once the box is emptied (the comment was posted, or every word deleted),
  // start again from writing, with no old link message showing.
  useEffect(() => {
    if (value === "") {
      setPreview(false);
      setProblem("");
    }
  }, [value]);

  /** Put the new words in the box and select what the change left selected. */
  function commit(next: TextEdit) {
    // The toolbar adds marks the box's own length limit does not see.
    if (next.value.length > maxLength) {
      setProblem(`That would make the words longer than ${maxLength.toLocaleString()} characters, so nothing was changed.`);
      return;
    }
    onChange(next.value);
    setProblem("");
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(next.start, next.end);
    });
  }

  function current(): TextEdit {
    const el = box.current;
    return { value, start: el?.selectionStart ?? value.length, end: el?.selectionEnd ?? value.length };
  }

  function format(f: RichFormat) {
    commit(applyFormat(current(), f));
  }

  // The words picked in the box are remembered when the link dialog opens: clicking into the dialog moves the selection away.
  const [linking, setLinking] = useState<TextEdit | null>(null);
  const latest = useRef(value);
  latest.current = value;

  function link() {
    setLinking(current());
  }

  /** Returns the plain reason the address cannot be a link, or null once the link is in. */
  function addLink(edit: TextEdit, url: string): string | null {
    // The words were remembered when this opened. If the box has changed since
    // (a post finished and emptied it), writing them back would resurrect them.
    if (latest.current !== edit.value) return "The comment box changed while this was open, so no link was added. Cancel and try again.";
    if (url.trim() === "" || url.trim() === "https://") return "Type the address first, starting with https://, http:// or mailto:.";
    const next = applyLink(edit, url);
    if (!next) return `“${url.trim()}” cannot be a link. A link must start with https://, http:// or mailto:.`;
    commit(next);
    return null;
  }

  function keys(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "b" || key === "i") {
      e.preventDefault();
      format(key === "b" ? "bold" : "italic");
    } else if (key === "k") {
      e.preventDefault();
      link();
    }
  }

  return (
    <div className="comment-editor">
      {visibleLabel && <span className="field-label">{visibleLabel}</span>}
      <div className="toolbar" role="toolbar" aria-label={`Formatting for ${label}`}>
        {BUTTONS.map((b) => (
          <button key={b.format} type="button" aria-label={b.label} title={b.title} disabled={disabled || preview} onClick={() => format(b.format)}>
            {b.shown}
          </button>
        ))}
        <button type="button" aria-label="Link" title="Link (Ctrl or ⌘ + K)" disabled={disabled || preview} onClick={link}>
          Link
        </button>
        {emojis && <EmojiPicker disabled={disabled || preview} onPick={(emoji) => commit(insertAtCursor(current(), emoji))} />}
        <button type="button" className="btn btn-sm preview-toggle" aria-pressed={preview} onClick={() => setPreview(!preview)}>
          {preview ? "Back to Writing" : "Preview"}
        </button>
      </div>
      {preview ? (
        <div className="preview" aria-label={`Preview of ${label}`}>
          {value.trim() ? <RichText body={value} className="body" /> : <p className="note">Nothing written yet, so there is nothing to preview.</p>}
        </div>
      ) : (
        <textarea
          ref={box}
          aria-label={label}
          placeholder={placeholder}
          rows={3}
          maxLength={maxLength}
          value={value}
          autoFocus={autoFocus}
          disabled={disabled}
          onKeyDown={keys}
          onChange={(e) => {
            setProblem("");
            onChange(e.target.value);
          }}
        />
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      {linking && <LinkDialog onAdd={(url) => addLink(linking, url)} onClose={() => setLinking(null)} />}
    </div>
  );
}

/**
 * Asks for a link's address in WaveCenter's own dialog, not the browser's box
 * (Alphire UX 9). It is drawn inside the comment form, so it is not a form of
 * its own (a form inside a form is not allowed): Enter adds the link here and
 * never posts the comment.
 */
function LinkDialog({ onAdd, onClose }: { onAdd: (url: string) => string | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState("https://");
  const [error, setError] = useState<string | null>(null);
  const pressedOutside = useRef(false);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    focusFirstField(dialog.current, true);
  }, []);

  function add() {
    const refused = onAdd(url);
    if (refused === null) dialog.current?.close();
    else setError(refused);
  }

  return (
    <dialog
      ref={dialog}
      className="confirm-dialog link-dialog"
      aria-label="Add Link"
      onClose={onClose}
      onMouseDown={(e) => {
        pressedOutside.current = outsideBox(dialog.current, e);
      }}
      onClick={(e) => {
        if (pressedOutside.current && outsideBox(dialog.current, e)) dialog.current?.close();
      }}
    >
      <DialogClose onClick={() => dialog.current?.close()} />
      <h2>Add Link</h2>
      <label htmlFor="link-address">Link to Which Address?</label>
      <input
        id="link-address"
        type="text"
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          }
        }}
      />
      <p className="note">It starts with https://, http:// or mailto:.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="buttons">
        <button type="button" className="btn btn-save" onClick={add}>Add Link</button>
        <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
      </div>
    </dialog>
  );
}
