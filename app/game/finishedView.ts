/**
 * How the "Your finished tasks" table on My Points is filtered and sorted in
 * the browser, on the tasks the page already read on the server: nothing here
 * reads or writes the database. Plain functions with their own tests
 * (finishedView.test.ts), modelled on the member table's (app/members/memberView.ts).
 */

/** The fields of a finished task the filter and sorts look at. */
export interface ViewFinished {
  id: string;
  title: string;
  /** When the task was made: the table's "Started" column (Dane, WC-299: option A). */
  createdAt: string;
  /** Null when the finish time was never recorded. */
  completedAt: string | null;
  points: number;
}

export type FinishedSortKey = "title" | "started" | "finished" | "points";
export type FinishedSort = { key: FinishedSortKey; ascending: boolean };

/** The order the table opens in: most recently finished first, as before. */
export const DEFAULT_FINISHED_SORT: FinishedSort = { key: "finished", ascending: false };

/** The way each column sorts on its first click: A–Z, newest first, newest first, lowest first. */
export const FIRST_CLICK_ASCENDING: Record<FinishedSortKey, boolean> = {
  title: true, started: false, finished: false, points: true,
};

/** One click on a column heading: sort by it, or reverse it if it is already the sort. */
export function nextSort(now: FinishedSort, key: FinishedSortKey): FinishedSort {
  if (now.key === key) return { key, ascending: !now.ascending };
  return { key, ascending: FIRST_CLICK_ASCENDING[key] };
}

/** A time as a number; a missing or unreadable one is null. */
function time(at: string | null): number | null {
  if (!at) return null;
  const t = Date.parse(at);
  return Number.isNaN(t) ? null : t;
}

/** Number order; a missing value always comes last, whichever way the column sorts. */
function compareTimes(a: number | null, b: number | null, sign: number): number {
  if (a === null || b === null) return (a === null ? 1 : 0) - (b === null ? 1 : 0);
  return sign * (a - b);
}

function compare(a: ViewFinished, b: ViewFinished, key: FinishedSortKey, sign: number): number {
  switch (key) {
    case "title":
      return sign * a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true });
    case "started":
      return compareTimes(time(a.createdAt), time(b.createdAt), sign);
    case "finished":
      return compareTimes(time(a.completedAt), time(b.completedAt), sign);
    case "points":
      return sign * (a.points - b.points);
  }
}

/** The tasks in the chosen order. Ties keep the order they came in. */
export function sortFinished<T extends ViewFinished>(tasks: T[], sort: FinishedSort): T[] {
  const sign = sort.ascending ? 1 : -1;
  return tasks
    .map((t, i) => ({ t, i }))
    .sort((a, b) => compare(a.t, b.t, sort.key, sign) || a.i - b.i)
    .map(({ t }) => t);
}

/** The filter bar's text: matched against the task's title, ignoring capitals. */
export function isFiltering(text: string): boolean {
  return text.trim() !== "";
}

export function filterFinished<T extends ViewFinished>(tasks: T[], text: string): T[] {
  const needle = text.trim().toLowerCase();
  return needle ? tasks.filter((t) => t.title.toLowerCase().includes(needle)) : tasks;
}
