## 2026-12-26 — Add search to WaveCenter tables, and filter Proposals by status and priority (#351)

Four tables now have a labelled search box: Proposals, Teams, Website pages and the scoring rules on the Game manager. Type and the table narrows as you type; a line under the box says "Showing 3 of 12" and, when nothing matches, the table says why and how to get everything back. Proposals can also be filtered by status and by priority. One Clear button resets the search and every filter together, and Escape in the box does the same.

A row you have open for editing is never hidden by the search, so what you typed in it is not lost (a scoring rule's cells are hidden rather than removed for the same reason). The search and the count text live in one shared piece (`app/TableSearch.tsx`, `app/tableFilter.ts`) so the other tables can use it later.

Review round 1 (same PR): the search bar now stays on one row at every width, as Dane's rule says. On Proposals the Status and Priority pickers moved into a small "Filters (2)" panel; on a phone the word "Search" leaves the screen (a screen reader still hears it). Searching the scoring rules now finds the words on screen ("Not active yet"), Website pages finds "Published" and "Home page" together, a failed load no longer also says the table is empty, Clear puts the cursor back in the search box, and a rule open for editing is counted.

### Third round (review notes, same PR)

- A scoring rule you are still changing (some factors chosen, or a save running) now stays on screen when a search would hide it.
- A failed save in a hidden row now shows in the message strip instead of vanishing inside the hidden row.
- The Filters panel uses WaveCenter's own colours, opens under its button, and closes on Escape or a click elsewhere.
- The "No ... match" line stays inside the visible table on a phone.
- Adding a proposal, team, page or scoring action clears the filters, so the new row is always visible.

Fourth round: the Filters panel on Proposals now always opens rightwards-anchored to the button's right edge, so it stays inside the window on phones held sideways. Adding a scoring action while a search is on no longer scrolls the page away: the message is drawn first, then the search is cleared, so the page stays put.
