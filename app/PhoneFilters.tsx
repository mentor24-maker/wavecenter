"use client";

/**
 * The extra filters of a filter bar (Alphire UX 8.10). On a screen wider than a
 * phone they are drawn as they always were, beside the search box. On a phone
 * (480px and below) they fold into one "Filters (n)" button with a small panel
 * under it, so the bar stays on one row. The panel closes on Escape (focus back
 * on its button) and on a click elsewhere. The state of the filters is the
 * table's own; this only draws where the boxes sit.
 */
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";

const PHONE = "(max-width: 480px)";

function subscribe(onChange: () => void) {
  const q = window.matchMedia(PHONE);
  q.addEventListener("change", onChange);
  return () => q.removeEventListener("change", onChange);
}

export default function PhoneFilters({ count, children }: { count: number; children: ReactNode }) {
  // The server cannot know the screen, so it draws the wide layout; a phone switches right after loading.
  const phone = useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const p = panel.current;
    if (!p) return;
    const away = (e: MouseEvent) => { if (p.open && !p.contains(e.target as Node)) p.open = false; };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && p.open) { p.open = false; p.querySelector("summary")?.focus(); e.stopPropagation(); }
    };
    document.addEventListener("mousedown", away);
    p.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", away); p.removeEventListener("keydown", key); };
  }, [phone]);
  if (!phone) return <>{children}</>;
  return (
    <details className="filter-panel phone-filters" ref={panel}>
      <summary>Filters{count ? ` (${count})` : ""}</summary>
      <div className="filter-pop">{children}</div>
    </details>
  );
}
