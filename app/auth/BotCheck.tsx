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
 * reloading the page. A submit made before the token is there is held until
 * it arrives, or for HOLD_MS at most (then it goes anyway, and Supabase
 * decides), so a quick Enter is not refused.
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

/**
 * How long a submit waits for the check's token before it goes anyway. Long
 * enough for the quiet check to finish; short enough that, while Supabase's
 * check is off, log-in never waits long on Cloudflare (WC-320 review).
 */
const HOLD_MS = 5000;

export default function BotCheck({ siteKey }: { siteKey: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const form = el.closest("form");
    let gone = false;
    let widget: string | undefined;
    let turnstile: Turnstile | undefined;
    // A fresh token is in the form, or the script could not load (then there
    // will never be one, and Supabase decides).
    let ready = false;
    let failed = false;
    // A submit held until the token arrives, and the one we send ourselves.
    let held: { submitter: HTMLElement | null; timer: ReturnType<typeof setTimeout> } | null = null;
    let releasing = false;

    const release = () => {
      if (!held || gone || !form) return;
      const { submitter, timer } = held;
      clearTimeout(timer);
      held = null;
      setWaiting(false);
      releasing = true;
      try {
        form.requestSubmit(submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement ? submitter : undefined);
      } finally {
        releasing = false;
      }
    };

    // A token works once. Hold a submit made before it arrives (a password
    // manager plus Enter, or a second try while a new one is fetched); let
    // the rest through, then ask for a new token. The reset waits a tick:
    // the form's data is read during the submit event, before this timer runs.
    const onSubmit = (event: SubmitEvent) => {
      if (!releasing && !ready && !failed) {
        event.preventDefault();
        if (!held) {
          held = { submitter: event.submitter, timer: setTimeout(release, HOLD_MS) };
          setWaiting(true);
        }
        return;
      }
      ready = false;
      setTimeout(() => {
        if (!gone && turnstile && widget) turnstile.reset(widget);
      }, 0);
    };
    form?.addEventListener("submit", onSubmit);

    loadTurnstile().then(
      (t) => {
        if (gone) return;
        turnstile = t;
        widget = t.render(el, {
          sitekey: siteKey,
          callback: () => {
            ready = true;
            setProblem(null);
            release();
          },
          "expired-callback": () => {
            ready = false;
          },
          "error-callback": () => {
            ready = false;
            setProblem(COULD_NOT_FINISH);
          },
        });
      },
      () => {
        if (gone) return;
        failed = true;
        setProblem(COULD_NOT_LOAD);
        release();
      },
    );

    return () => {
      gone = true;
      if (held) clearTimeout(held.timer);
      form?.removeEventListener("submit", onSubmit);
      if (turnstile && widget) turnstile.remove(widget);
    };
  }, [siteKey]);

  return (
    <>
      <div ref={box} className="bot-check" />
      {waiting && <p className="note" role="status">Finishing the bot check, then sending…</p>}
      {problem && <p className="error" role="alert">{problem}</p>}
    </>
  );
}
