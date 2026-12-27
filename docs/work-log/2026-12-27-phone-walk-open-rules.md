## 2026-12-27 — Walk every WaveCenter screen in a browser and settle the Open rules (slice A: phones) (#357)

Dane chose slice A: phone widths only. I opened 34 screens as an admin at 390 and 360 pixels, in light and dark, on a local stand-in with made-up data, and filled every text box with an 80-letter word to see what broke.

Five screens ran past the edge of a phone, and are fixed:

- A task's page, a meeting's page, a team's page, a project's page and a tag's page each had a facts list whose value column grew with a long word. The column can now shrink and wraps the word.
- A project's Edit page: the Add a Tag box was as wide as its longest tag name. It now stays in the window.
- A long section heading (a meeting's title) now wraps instead of widening the page.

After the fixes no page scrolls sideways on any walked screen. The rulebook table now says what was seen: row 10.3 is settled by hand, and every row still Open points at its own follow-up ticket: WC-407 (desktop, visitor, dialogs, errors), WC-408 (published pages), WC-409 (filter bars, header name, fixed widths) and WC-410 (Dane's call on the gold borders).

Review sent it back: the first walk missed three screens, because it did not put enough linked content on them. The second walk added a normal chat message, a tag, details text, threads and linked tasks, and walked a project thread, a team thread, one open chat and a website page's edit view as well. It found the chat list, a project's page and Edit page, linked tasks, sub-projects and thread titles still pushing past the edge. They now wrap long words, and any note line wraps too. All 34 screens now measure no sideways scroll at 390 and 360 pixels, light and dark. Proposals is now walked with a real item.
