## 2026-12-26 — Add search to WaveCenter tables, and filter Proposals by status and priority (#351)

Four tables now have a labelled search box: Proposals, Teams, Website pages and the scoring rules on the Game manager. Type and the table narrows as you type; a line under the box says "Showing 3 of 12" and, when nothing matches, the table says why and how to get everything back. Proposals can also be filtered by status and by priority. One Clear button resets the search and every filter together, and Escape in the box does the same.

A row you have open for editing is never hidden by the search, so what you typed in it is not lost (a scoring rule's cells are hidden rather than removed for the same reason). The search and the count text live in one shared piece (`app/TableSearch.tsx`, `app/tableFilter.ts`) so the other tables can use it later.
