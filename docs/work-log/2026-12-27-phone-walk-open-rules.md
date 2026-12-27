## 2026-12-27 — Walk every WaveCenter screen in a browser and settle the Open rules (slice A: phones) (#357)

Dane chose slice A: phone widths only. I opened 33 screens as an admin at 390 and 360 pixels, in light and dark, on a local stand-in with made-up data, and filled every text box with an 80-letter word to see what broke.

Five screens ran past the edge of a phone, and are fixed:

- A task's page, a meeting's page, a team's page, a project's page and a tag's page each had a facts list whose value column grew with a long word. The column can now shrink and wraps the word.
- A project's Edit page: the Add a Tag box was as wide as its longest tag name. It now stays in the window.
- A long section heading (a meeting's title) now wraps instead of widening the page.

After the fixes no page scrolls sideways on any walked screen. The rulebook table now says what was seen: row 10.3 is settled by hand, and every row still Open points at its own follow-up ticket: WC-407 (desktop, visitor, dialogs, errors), WC-408 (published pages), WC-409 (filter bars, header name, fixed widths) and WC-410 (Dane's call on the gold borders).
