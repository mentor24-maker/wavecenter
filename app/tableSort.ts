/**
 * Plain sorting and search for the tables that sort in the browser on rows
 * the page already loaded (Alphire UX 8.6, 8.7). Nothing here reads or
 * writes the database. A column is text, a number or a date; text sorts
 * A to Z ignoring case, with numbers in order ("Team 2" before "Team 10").
 */
import type { ColumnSort } from "./SortHeading";

export type SortValue = string | number | null | undefined;

const words = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

function compareValues(a: SortValue, b: SortValue): number {
  // An empty value goes last whichever way the column runs; the caller flips only real values.
  if (typeof a === "number" && typeof b === "number") return a - b;
  return words(String(a ?? ""), String(b ?? ""));
}

/** One click on a heading: sort by it, or turn the order round if it is already the sort. */
export function nextColumnSort<K extends string>(now: ColumnSort<K>, key: K, firstAscending: boolean = true): ColumnSort<K> {
  if (now?.key === key) return { key, ascending: !now.ascending };
  return { key, ascending: firstAscending };
}

/** The rows in the chosen order. With no sort, the order they came in. Ties keep their order. */
export function sortRows<T, K extends string>(rows: T[], sort: ColumnSort<K>, value: (row: T, key: K) => SortValue): T[] {
  if (!sort) return rows;
  const sign = sort.ascending ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i }))
    .sort((x, y) => {
      const a = value(x.row, sort.key);
      const b = value(y.row, sort.key);
      const aEmpty = a === null || a === undefined || a === "";
      const bEmpty = b === null || b === undefined || b === "";
      if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
      return sign * compareValues(a, b) || x.i - y.i;
    })
    .map((x) => x.row);
}

/** Does the row hold every word typed? Case does not matter. */
export function matchesSearch(text: string, search: string): boolean {
  const needles = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (needles.length === 0) return true;
  const hay = text.toLowerCase();
  return needles.every((n) => hay.includes(n));
}
