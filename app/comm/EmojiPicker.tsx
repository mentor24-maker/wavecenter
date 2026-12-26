"use client";

/**
 * The emoji button beside Comm's message boxes (WC-346), shared by Sync and
 * Async. Emojis are ordinary characters, so the list is our own and a message
 * is stored as before. Opening it puts the keyboard on the first emoji;
 * choosing one, Escape, or leaving it closes it.
 */
import { useEffect, useRef, useState } from "react";

const EMOJIS: [string, string][] = [
  ["😀", "Grinning face"], ["😄", "Smiling face with open mouth"], ["😁", "Beaming face"], ["😂", "Tears of joy"],
  ["🙂", "Slightly smiling face"], ["😉", "Winking face"], ["😊", "Smiling face with smiling eyes"], ["😍", "Heart eyes"],
  ["😎", "Smiling face with sunglasses"], ["🤔", "Thinking face"], ["😅", "Grinning face with sweat"], ["😬", "Grimacing face"],
  ["😮", "Surprised face"], ["😢", "Crying face"], ["😭", "Loudly crying face"], ["😡", "Angry face"],
  ["😴", "Sleeping face"], ["🤯", "Exploding head"], ["🥳", "Partying face"], ["🤗", "Hugging face"],
  ["👍", "Thumbs up"], ["👎", "Thumbs down"], ["👏", "Clapping hands"], ["🙌", "Raised hands"],
  ["🙏", "Folded hands"], ["👋", "Waving hand"], ["💪", "Flexed biceps"], ["🤝", "Handshake"],
  ["👀", "Eyes"], ["❤️", "Red heart"], ["🔥", "Fire"], ["✨", "Sparkles"],
  ["🎉", "Party popper"], ["🏆", "Trophy"], ["⭐", "Star"], ["💡", "Light bulb"],
  ["✅", "Check mark"], ["❌", "Cross mark"], ["❓", "Question mark"], ["❗", "Exclamation mark"],
  ["🚀", "Rocket"], ["🌊", "Wave"], ["☕", "Coffee"], ["📅", "Calendar"],
  ["📌", "Pushpin"], ["💬", "Speech bubble"], ["⏰", "Alarm clock"], ["💯", "Hundred points"],
];

export default function EmojiPicker({ onPick, disabled = false }: { onPick: (emoji: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const shown = open && !disabled;

  useEffect(() => {
    if (!shown) return;
    first.current?.focus();
    // A click anywhere else closes it (Safari does not move focus on a click).
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [shown]);

  return (
    <span
      className="emoji-picker"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !shown) return;
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        toggle.current?.focus();
      }}
      onBlur={(e) => {
        // Tabbing on past the last emoji closes it.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button ref={toggle} type="button" className="quiet" aria-label="Add an emoji" title="Add an Emoji" aria-expanded={shown} disabled={disabled} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">🙂</span>
      </button>
      {shown && (
        <span className="emoji-list" role="group" aria-label="Emojis">
          {EMOJIS.map(([emoji, name], i) => (
            <button
              key={emoji}
              ref={i === 0 ? first : undefined}
              type="button"
              className="emoji-choice"
              aria-label={name}
              title={name}
              onClick={() => {
                setOpen(false);
                onPick(emoji);
              }}
            >
              {emoji}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
