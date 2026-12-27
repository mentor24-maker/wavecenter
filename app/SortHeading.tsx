/**
 * The one sort heading every sortable table uses (Alphire UX 8.7): a column
 * heading that is a button, with an arrow for the direction and `aria-sort`
 * so a screen reader hears it. It works from the keyboard because it is a
 * real button. Press it to sort; press it again to turn the order round.
 * Each table keeps its own sort state and its own first-click direction.
 */
import type { ReactNode } from "react";

/** The sort a table is in: a column and a direction, or null for the order it came in. */
export type ColumnSort<K extends string = string> = { key: K; ascending: boolean } | null;

export function ariaSortOf(sort: { key: string; ascending: boolean } | null, key: string): "ascending" | "descending" | "none" {
  if (!sort || sort.key !== key) return "none";
  return sort.ascending ? "ascending" : "descending";
}

export default function SortHeading({
  label,
  columnKey,
  sort,
  onSort,
  className,
  as = "th",
  title,
}: {
  label: ReactNode;
  columnKey: string;
  sort: { key: string; ascending: boolean } | null;
  onSort: (key: string) => void;
  className?: string;
  /** "th" in a table; "span" for the Tasks list's own grid header. */
  as?: "th" | "span";
  title?: string;
}) {
  const state = ariaSortOf(sort, columnKey);
  const button = (
    <button type="button" className="sort" title={title} onClick={() => onSort(columnKey)}>
      {label}
      <span aria-hidden="true" className="arrow">{state === "ascending" ? "▲" : state === "descending" ? "▼" : ""}</span>
    </button>
  );
  if (as === "span") {
    return <span className={className} role="columnheader" aria-sort={state}>{button}</span>;
  }
  return <th scope="col" className={className} aria-sort={state}>{button}</th>;
}
