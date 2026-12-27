/**
 * The one rule for showing and clearing results on a screen (Alphire UX 7).
 * Plain TypeScript with no React, so it is tested on its own; the strip
 * component (app/MessageStrip.tsx) only draws what this says.
 *
 * - One message shows in the strip at a time.
 * - An error stays until its × or until the same action is tried again.
 * - A success closes by itself after SUCCESS_MS (the component sets the timer).
 * - An error that another message pushes out of the strip is not lost: it moves
 *   to `displaced`, and the form it came from draws it beside itself, in the
 *   error colour, until its ×, or until that action is tried again.
 * - A working line ("Saving…") lives apart from results and stays until its
 *   step ends, however it ends.
 */

export const SUCCESS_MS = 4000;

export type MessageKind = "error" | "success";

export interface Message {
  id: number;
  kind: MessageKind;
  text: string;
  /** What action made it, e.g. "role:<member id>". The same action clears it when tried again. */
  scope: string;
}

export interface Working {
  scope: string;
  text: string;
}

export interface StripState {
  current: Message | null;
  displaced: Message[];
  working: Working[];
  next: number;
}

export const emptyStrip: StripState = { current: null, displaced: [], working: [], next: 1 };

export type StripAction =
  | { type: "show"; kind: MessageKind; text: string; scope: string }
  | { type: "dismiss"; id: number }
  | { type: "retry"; scope: string }
  | { type: "begin"; scope: string; text: string }
  | { type: "end"; scope: string };

export function stripReducer(state: StripState, action: StripAction): StripState {
  switch (action.type) {
    case "show": {
      const message: Message = { id: state.next, kind: action.kind, text: action.text, scope: action.scope };
      // A new message for an action replaces that action's older ones.
      const displaced = state.displaced.filter((m) => m.scope !== action.scope);
      const old = state.current;
      if (old && old.kind === "error" && old.scope !== action.scope) displaced.push(old);
      return { ...state, current: message, displaced, next: state.next + 1 };
    }
    case "dismiss":
      return {
        ...state,
        current: state.current?.id === action.id ? null : state.current,
        displaced: state.displaced.filter((m) => m.id !== action.id),
      };
    case "retry":
      // Trying the same action again clears its old error (not a success: that closes by itself).
      return {
        ...state,
        current: state.current && state.current.kind === "error" && state.current.scope === action.scope ? null : state.current,
        displaced: state.displaced.filter((m) => m.scope !== action.scope),
      };
    case "begin":
      return { ...state, working: [...state.working.filter((w) => w.scope !== action.scope), { scope: action.scope, text: action.text }] };
    case "end":
      return { ...state, working: state.working.filter((w) => w.scope !== action.scope) };
  }
}

/**
 * Whether a message's scope belongs to a form or row's scope: the same scope,
 * or one nested under it with a ":" (so "task:1:discussion" holds
 * "task:1:discussion:reply"). A scope that merely starts with the same letters
 * ("rescore" and "rescore-preview") is a different one.
 */
export function scopeWithin(scope: string, owner: string): boolean {
  return scope === owner || scope.startsWith(owner + ":");
}

/** Errors a form should draw beside itself: the ones the strip no longer shows. */
export function displacedFor(state: StripState, scopeOwner: string): Message[] {
  return state.displaced.filter((m) => scopeWithin(m.scope, scopeOwner));
}

/** The working line for one scope, or null. */
export function workingFor(state: StripState, scope: string): string | null {
  return state.working.find((w) => w.scope === scope)?.text ?? null;
}

/**
 * Errors that were pushed out of the strip and have no form or row on the
 * screen to draw them (it was cancelled, deleted or filtered away). The strip
 * draws these itself, so an error is never lost. `mounted` is every scope a
 * form or row is currently drawing errors for.
 */
export function orphanedErrors(state: StripState, mounted: readonly string[]): Message[] {
  return state.displaced.filter((m) => !mounted.some((scope) => scopeWithin(m.scope, scope)));
}

/** Within this many pixels of the top of the page, the reader is "at the top". */
export const TOP_PX = 8;

/**
 * Whether the strip floats over the page (takes no room) or takes its own room
 * between the header and the page. At the top there is no place to hold, so it
 * takes room and covers nothing clickable; scrolled down it floats, so a result
 * never pushes the reader's place. Decided when the strip goes from empty to
 * showing something, and flipped to taking room if the reader scrolls back to the top.
 */
export function stripFloats(scrollY: number): boolean {
  return scrollY > TOP_PX;
}

/**
 * How far to scroll so a row the reader is working on stays where it was on
 * screen after the layout above it changed (an old error drawn above it, the
 * strip growing). Zero at the top of the page, where pushing down is wanted.
 */
export function holdShift(topBefore: number, topAfter: number, scrollY: number): number {
  if (scrollY <= TOP_PX) return 0;
  return topAfter - topBefore;
}

/**
 * Run a long step with a working line that every way of ending clears: it
 * finishes, it fails, or it is cut off (a dropped connection, an abort). The
 * strip component's `track` is this with the component's dispatch.
 */
export async function trackStep<T>(dispatch: (action: StripAction) => void, scope: string, text: string, step: () => Promise<T>): Promise<T> {
  dispatch({ type: "begin", scope, text });
  try {
    return await step();
  } finally {
    dispatch({ type: "end", scope });
  }
}
