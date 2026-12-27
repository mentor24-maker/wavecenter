"use client";

/**
 * The one search bar every filterable table uses (Alphire UX 8.6): a labelled
 * search box, any extra filters (passed as children), a Clear button that is
 * there only when something is filtered, and a "Showing N of M" line that
 * is announced to a screen reader. Escape in the box clears everything. The
 * table owns the filter state; this only draws it.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { showingLabel } from "./tableFilter";

export default function TableSearch({
  label,
  noun,
  query,
  onQuery,
  onClear,
  filtered,
  shown,
  total,
  filterCount,
  children,
}: {
  /** The box's label, e.g. "Search". */
  label: string;
  /** One row's name, for "Showing 3 of 12 proposals". */
  noun: string;
  query: string;
  onQuery: (q: string) => void;
  /** Resets the search and every other filter of the table. */
  onClear: () => void;
  /** True when the search or any filter is set. */
  filtered: boolean;
  shown: number;
  total: number;
  /**
   * When the table has extra filters (the children), their number now in force.
   * They sit in a small "Filters (n)" panel so the bar stays one row at any
   * width (Alphire UX 8.10).
   */
  filterCount?: number;
  children?: ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  // Clear removes its own button; put focus back in the box so a keyboard user keeps their place.
  const clear = () => { onClear(); box.current?.focus(); };
  // The Filters panel closes on Escape (focus back on its button) and on a click anywhere else.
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
  }, [children]);
  return (
    <div className="table-search" role="search" aria-label={`Filter the ${noun}s`}>
      <div className="line">
        <label htmlFor={`${id}-q`}>{label}</label>
        <input ref={box} id={`${id}-q`} type="text" autoComplete="off" value={query} placeholder="Type to filter"
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape" && filtered) { e.preventDefault(); clear(); } }} />
        {children && (
          <details className="filter-panel" ref={panel}>
            <summary>Filters{filterCount ? ` (${filterCount})` : ""}</summary>
            <div className="filter-pop">{children}</div>
          </details>
        )}
        {filtered && <button type="button" className="btn" onClick={clear}>Clear</button>}
      </div>
      <p className="note" role="status">{showingLabel(shown, total, noun)}</p>
    </div>
  );
}
