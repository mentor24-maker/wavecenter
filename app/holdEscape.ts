import { useEffect } from "react";

/**
 * While `active` (a save or removal is under way), swallow the Escape key.
 * Chrome lets a page block a dialog's cancel event only so many times in a row,
 * so a third Escape would shut the box mid-save. Stopping the key itself works
 * every time. It listens on the document: a button that disables itself moves
 * the keyboard to the page body, so the dialog never hears the key.
 */
export function useHoldEscape(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const stop = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") e.preventDefault();
    };
    document.addEventListener("keydown", stop, true);
    return () => document.removeEventListener("keydown", stop, true);
  }, [active]);
}
