"use client";

/**
 * The bot check (Cloudflare Turnstile, WC-320), placed inside a signed-out
 * form. Cloudflare's script draws the check and writes its one-time token
 * into a hidden field of the form (`cf-turnstile-response`), which the
 * form's server action passes to Supabase. Only the public site key is here;
 * the secret key lives in Supabase.
 *
 * A token works once and expires after a few minutes. Turnstile renews an
 * expired one by itself; after every submit this asks for a new one too, so
 * a refused attempt (a wrong password, say) can be tried again without
 * reloading the page.
 */
import { useEffect, useRef, useState } from "react";
import { TURNSTILE_SCRIPT } from "./turnstile";

type Turnstile = {
  render(el: HTMLElement, options: Record<string, unknown>): string | undefined;
  reset(id: string): void;
  remove(id: string): void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

/** One script load per page, however many times a form mounts. */
let loading: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (loading) return loading;
  loading = new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("no turnstile")));
    script.onerror = () => reject(new Error("script did not load"));
    document.head.appendChild(script);
  }).catch((e) => {
    // Let a later mount try again (the blocker may have been switched off).
    loading = null;
    throw e;
  });
  return loading;
}

const COULD_NOT_LOAD =
  "The bot check could not load, so this form will probably be refused. A browser blocker may be stopping it " +
  "(it comes from challenges.cloudflare.com): allow that, then reload the page.";
const COULD_NOT_FINISH =
  "The bot check could not finish. Wait a moment for it to try again, or reload the page.";

export default function BotCheck({ siteKey }: { siteKey: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    let widget: string | undefined;
    let turnstile: Turnstile | undefined;

    // Read the form's data first, then ask for a new token: the submit event
    // finishes (and the form's data is taken) before this timer runs.
    const form = el.closest("form");
    const renew = () => setTimeout(() => {
      if (!gone && turnstile && widget) turnstile.reset(widget);
    }, 0);
    form?.addEventListener("submit", renew);

    loadTurnstile().then(
      (t) => {
        if (gone) return;
        turnstile = t;
        widget = t.render(el, {
          sitekey: siteKey,
          callback: () => setProblem(null),
          "error-callback": () => setProblem(COULD_NOT_FINISH),
        });
      },
      () => {
        if (!gone) setProblem(COULD_NOT_LOAD);
      },
    );

    return () => {
      gone = true;
      form?.removeEventListener("submit", renew);
      if (turnstile && widget) turnstile.remove(widget);
    };
  }, [siteKey]);

  return (
    <>
      <div ref={box} className="bot-check" />
      {problem && <p className="error" role="alert">{problem}</p>}
    </>
  );
}
