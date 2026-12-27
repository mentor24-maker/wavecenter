/**
 * Plain searching for the tables that filter in the browser on rows the page
 * already loaded (Alphire UX 8.6). Nothing here reads or writes the database.
 * A search matches when every word typed appears somewhere in the row's text,
 * ignoring case and the order of the words.
 */

/** True when every word of `query` is found in at least one of `texts`. An empty query matches everything. */
export function matchesSearch(query: string, ...texts: (string | number | null | undefined)[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = texts.map((t) => String(t ?? "")).join("\n").toLowerCase();
  return words.every((w) => haystack.includes(w));
}

/** "Showing 3 of 12", the sentence under a table's search box. */
export function showingLabel(shown: number, total: number, noun: string): string {
  return `Showing ${shown} of ${total} ${total === 1 ? noun : `${noun}s`}`;
}

/**
 * Why a filtered table has no rows, in plain words. `parts` are the filters
 * in force, e.g. `["the word “draft”", "status Doing"]`.
 */
export function noMatchText(noun: string, parts: string[]): string {
  const by = parts.length ? ` ${parts.join(" and ")}` : "";
  return `No ${noun}s match${by}. Press Clear to see every ${noun}.`;
}
