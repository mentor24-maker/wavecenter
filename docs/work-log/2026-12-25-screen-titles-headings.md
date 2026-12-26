## 2026-12-25 — Give every WaveCenter screen one clear title and tidy headings (#338)

Every screen now starts the same way: one plain title, the screen's main button
at its right, and, where pages nest, a small trail above it that leads back
(Projects › the project's name › Edit, Teams › the team's name › Discussion,
Admin › Website › the page's name). Titles like "Edit project: Name" and
"Discussion: Name" are gone; the name moved into the trail.

Section headings used to be small spaced capitals. They are now ordinary
headings in three steps (title, section, sub-section). Every heading, button,
form label, column heading and open-or-close toggle is written in Title Case.
A new check in `npm run verify` reads the screens' source and fails when one is
not, so it stays that way.

The Game menu (My Points, Leaderboard, Manage) and Comm's Sync and Async are now
one and the same tab bar, drawn as links.

What did not change, on purpose: published website pages (including Home when a
page is set as home), the page editor, the signed-out picture pages and Home's
glass boxes keep their old sizes and capitals.
