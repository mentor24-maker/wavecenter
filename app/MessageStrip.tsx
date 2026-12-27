"use client";

/**
 * The message strip (Alphire UX 7.1): one place between the header and the
 * page where a screen's results show. An error stays until its ×; a success
 * closes after four seconds. At the top of the page the strip takes its own
 * room and covers nothing; scrolled down it floats at the top of the window,
 * so a save far down a long list still shows its result without moving the
 * reader's place (an exception to 7.2's scroll-to-card, recorded in
 * docs/ALPHIRE_UX.md). The rule for showing and clearing is the plain module
 * app/lib/messageStrip.ts; this file only draws it.
 *
 * A screen wraps its content in <MessageProvider>; forms call useMessages().
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { displacedFor, emptyStrip, holdShift, stripFloats, TOP_PX, orphanedErrors, scopeWithin, stripReducer, SUCCESS_MS, trackStep, workingFor, type Message, type StripState } from "./lib/messageStrip.ts";

interface Messages {
  state: StripState;
  /** Say a save worked. Names its thing in `text`. */
  success: (scope: string, text: string) => void;
  /** Say a save failed. Stays until its × or until `retry(scope)`. */
  error: (scope: string, text: string) => void;
  /** The same action is being tried again: clear its old error. */
  retry: (scope: string) => void;
  dismiss: (id: number) => void;
  /** Run a step with a working line that every way of ending clears. */
  track: <T>(scope: string, text: string, step: () => Promise<T>) => Promise<T>;
  /** @internal KeptErrors tells the strip which scopes it is drawing. */
  mounted: readonly string[];
  watch: (scope: string) => () => void;
  /** @internal A modal pop-up covers the page strip; <DialogStrip> tells the provider to draw it inside the pop-up instead. */
  dialogs: number;
  claimDialog: () => () => void;
}

/** The row a scope's message is about: the element marked with the longest scope the message's scope starts with. */
function rowFor(scope: string): Element | null {
  let best: Element | null = null;
  let bestLength = -1;
  for (const el of document.querySelectorAll("[data-message-scope]")) {
    const mark = el.getAttribute("data-message-scope") ?? "";
    if (scopeWithin(scope, mark) && mark.length > bestLength) {
      best = el;
      bestLength = mark.length;
    }
  }
  return best;
}

const Context = createContext<Messages | null>(null);

export function useMessages(): Messages {
  const messages = useContext(Context);
  if (!messages) throw new Error("useMessages needs a <MessageProvider> around the screen.");
  return messages;
}

export function MessageProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(stripReducer, emptyStrip);
  // The row the reader is working on: where it sits before a message changes
  // the layout above it, so it can be held still afterwards.
  const anchor = useRef<{ scope: string; top: number } | null>(null);
  const hold = useCallback((scope: string) => {
    const el = rowFor(scope);
    if (!el) return;
    const mine = { scope, top: el.getBoundingClientRect().top };
    anchor.current = mine;
    // A message that changes nothing drawn must not leave a stale position behind.
    setTimeout(() => { if (anchor.current === mine) anchor.current = null; }, 200);
  }, []);
  const success = useCallback((scope: string, text: string) => { hold(scope); dispatch({ type: "show", kind: "success", scope, text }); }, [hold]);
  const error = useCallback((scope: string, text: string) => { hold(scope); dispatch({ type: "show", kind: "error", scope, text }); }, [hold]);
  const retry = useCallback((scope: string) => { hold(scope); dispatch({ type: "retry", scope }); }, [hold]);
  const dismiss = useCallback((id: number) => dispatch({ type: "dismiss", id }), []);
  const track = useCallback(async <T,>(scope: string, text: string, step: () => Promise<T>): Promise<T> => {
    return trackStep(dispatch, scope, text, step);
  }, []);

  // Which scopes have a form or row on screen to draw their kept errors.
  const [mounted, setMounted] = useState<string[]>([]);
  const watch = useCallback((scope: string) => {
    setMounted((list) => [...list, scope]);
    return () => setMounted((list) => {
      const at = list.indexOf(scope);
      return at < 0 ? list : [...list.slice(0, at), ...list.slice(at + 1)];
    });
  }, []);

  // A success closes by itself after four seconds.
  const current = state.current;
  useEffect(() => {
    if (!current || current.kind !== "success") return;
    const timer = setTimeout(() => dismiss(current.id), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [current, dismiss]);

  // A modal pop-up sits above the page strip, so while one is open the strip is
  // drawn inside it (<DialogStrip>) and not behind it, never in both.
  const [dialogs, setDialogs] = useState(0);
  const claimDialog = useCallback(() => {
    setDialogs((n) => n + 1);
    return () => setDialogs((n) => n - 1);
  }, []);

  const orphans = orphanedErrors(state, mounted);
  const showing = Boolean(current) || orphans.length > 0;

  // At the top the strip takes its own room; scrolled down it floats.
  const [floating, setFloating] = useState(false);
  const [wasShowing, setWasShowing] = useState(false);
  if (showing !== wasShowing) {
    setWasShowing(showing);
    if (showing) setFloating(typeof window !== "undefined" && stripFloats(window.scrollY));
  }
  useEffect(() => {
    if (!floating) return;
    const onScroll = () => { if (window.scrollY <= TOP_PX) setFloating(false); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [floating]);

  // Hold the worked-on row still when what is drawn above it changed height.
  useLayoutEffect(() => {
    const held = anchor.current;
    if (!held) return;
    anchor.current = null;
    const el = rowFor(held.scope);
    if (!el) return;
    // A row inside an open pop-up is not held: scrolling would move the page behind it.
    if (el.closest("dialog[open]")) return;
    const shift = holdShift(held.top, el.getBoundingClientRect().top, window.scrollY);
    if (shift) window.scrollBy(0, shift);
  }, [state, floating]);

  const value = useMemo(() => ({ state, success, error, retry, dismiss, track, mounted, watch, dialogs, claimDialog }), [state, success, error, retry, dismiss, track, mounted, watch, dialogs, claimDialog]);
  return (
    <Context.Provider value={value}>
      {dialogs === 0 && (
        <div className={floating ? "message-strip floating" : "message-strip"} role="region" aria-label="Messages">
          {current && <StripMessage message={current} onClose={() => dismiss(current.id)} />}
          {orphans.map((m) => (
            <StripMessage key={m.id} message={m} onClose={() => dismiss(m.id)} />
          ))}
        </div>
      )}
      {children}
    </Context.Provider>
  );
}

function StripMessage({ message, onClose }: { message: Message; onClose: () => void }) {
  const isError = message.kind === "error";
  return (
    <p className={isError ? "message-strip-item error" : "message-strip-item message-success"} role={isError ? "alert" : "status"}>
      <span>{message.text}</span>
      {isError && (
        <button type="button" className="message-close" aria-label="Close this message" onClick={onClose}>×</button>
      )}
    </p>
  );
}

/**
 * The strip, drawn inside a modal pop-up (put it near the top of the dialog).
 * While it is on screen the page strip steps aside, so a result made inside the
 * pop-up shows where the reader can see it, once.
 */
export function DialogStrip() {
  const { state, dismiss, mounted, claimDialog } = useMessages();
  useEffect(() => claimDialog(), [claimDialog]);
  const orphans = orphanedErrors(state, mounted);
  return (
    <div className="message-strip in-dialog" role="region" aria-label="Messages">
      {state.current && <StripMessage message={state.current} onClose={() => dismiss(state.current!.id)} />}
      {orphans.map((m) => (
        <StripMessage key={m.id} message={m} onClose={() => dismiss(m.id)} />
      ))}
    </div>
  );
}

/** Errors the strip no longer shows, drawn beside the form that made them. */
export function KeptErrors({ scope }: { scope: string }) {
  const { state, dismiss, watch } = useMessages();
  useEffect(() => watch(scope), [watch, scope]);
  return (
    <>
      {displacedFor(state, scope).map((m) => (
        <span key={m.id} className="error block kept-error" role="alert">
          {m.text}
          <button type="button" className="message-close" aria-label="Close this message" onClick={() => dismiss(m.id)}>×</button>
        </span>
      ))}
    </>
  );
}

/** The working line for one step, or nothing. With `under`, the line of any step whose scope starts with it. */
export function WorkingLine({ scope, under = false }: { scope: string; under?: boolean }) {
  const { state } = useMessages();
  const text = under ? state.working.find((w) => scopeWithin(w.scope, scope))?.text ?? null : workingFor(state, scope);
  return text ? <span className="note block" role="status">{text}</span> : null;
}
