/**
 * What a Tasks save tells the message strip (app/MessageStrip.tsx): its own
 * name in the strip's scopes, and the sentences for how it ended. Every
 * sentence names its thing (which task, comment or file), so a result is
 * understood after the row it came from has moved or gone.
 */
import type { SaveResult } from "./actions";

export interface SaveNote {
  /** Which action on the row, so the same action tried again clears its own old error and no other. */
  key: string;
  /** Starts the error, before the reason the server gave: "Priority of “X” was not saved." */
  failed: string;
  /** The success sentence. */
  done: string;
  /** A removal asks in its own dialog, which says why it was refused: the strip then shows only the success. */
  asked?: boolean;
  /** A save made as the reader's pointer goes down elsewhere (a box saved on blur): its old error clears when the result arrives, not when the save starts, so nothing moves under the click. */
  late?: boolean;
}

/** A save as the list and the Discussion run it: resolves true only on a confirmed save. */
export type RunSave = (action: () => Promise<SaveResult>, note: SaveNote) => Promise<boolean>;

/** A task or comment's name in a sentence, kept short. */
export function quoted(words: string, most = 60): string {
  const flat = words.replace(/\s+/g, " ").trim();
  return `“${flat.length > most ? `${flat.slice(0, most)}…` : flat}”`;
}
