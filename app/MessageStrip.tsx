"use client";

/**
 * The message strip (Alphire UX 7.1): one place between the header and the
 * page where a screen's results show. An error stays until its ×; a success
 * closes after four seconds. The strip sticks to the top of the window, so a
 * save far down a long list still shows its result without moving the
 * reader's place (an exception to 7.2's scroll-to-card, recorded in
 * docs/ALPHIRE_UX.md). The rule for showing and clearing is the plain module
 * app/lib/messageStrip.ts; this file only draws it.
 *
 * A screen wraps its content in <MessageProvider>; forms call useMessages().
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from "react";
import { displacedFor, emptyStrip, orphanedErrors, stripReducer, SUCCESS_MS, workingFor, type Message, type StripState } from "./lib/messageStrip.ts";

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
}

const Context = createContext<Messages | null>(null);

export function useMessages(): Messages {
  const messages = useContext(Context);
  if (!messages) throw new Error("useMessages needs a <MessageProvider> around the screen.");
  return messages;
}

export function MessageProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(stripReducer, emptyStrip);
  const success = useCallback((scope: string, text: string) => dispatch({ type: "show", kind: "success", scope, text }), []);
  const error = useCallback((scope: string, text: string) => dispatch({ type: "show", kind: "error", scope, text }), []);
  const retry = useCallback((scope: string) => dispatch({ type: "retry", scope }), []);
  const dismiss = useCallback((id: number) => dispatch({ type: "dismiss", id }), []);
  const track = useCallback(async <T,>(scope: string, text: string, step: () => Promise<T>): Promise<T> => {
    dispatch({ type: "begin", scope, text });
    try {
      return await step();
    } finally {
      dispatch({ type: "end", scope });
    }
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

  const value = useMemo(() => ({ state, success, error, retry, dismiss, track, mounted, watch }), [state, success, error, retry, dismiss, track, mounted, watch]);
  return (
    <Context.Provider value={value}>
      <div className="message-strip" role="region" aria-label="Messages">
        {current && <StripMessage message={current} onClose={() => dismiss(current.id)} />}
        {orphanedErrors(state, mounted).map((m) => (
          <StripMessage key={m.id} message={m} onClose={() => dismiss(m.id)} />
        ))}
      </div>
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

/** The working line for one step, or nothing. */
export function WorkingLine({ scope }: { scope: string }) {
  const { state } = useMessages();
  const text = workingFor(state, scope);
  return text ? <span className="note block" role="status">{text}</span> : null;
}
