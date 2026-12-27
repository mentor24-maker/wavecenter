## 2026-12-27 — Check every WaveCenter screen against the shared rulebook (#353)

This was the last ticket in the series that moved WaveCenter onto the shared screen rules. It was too big to do honestly in one go, so Dane picked the "paper first" slice.

What changed: `docs/ALPHIRE_UX.md` now has one table with every rule from sections 1 to 10, saying whether it is met (and which automatic check would fail if it broke), done by hand, a deliberate exception, or still open. A new check in `npm run verify` fails if a rule is missing from the table or an open rule has no ticket to settle it. The notes at the top of the stylesheet now match the measured contrast, and eight unused style lines were removed. One sentence about Proposals that overstated what the page does was corrected.

Why it matters: Dane can now see in one place how far the switch got and what is left. What is left is two follow-up tickets: walking every screen in a real browser (WC-399, which includes the two pages that scroll sideways on a phone and Dane's call on the gold borders being a little light) and replacing written-out sizes in the stylesheet (WC-400).

### After review

The first review found that several rows marked "Met" were not really held by
any check: a deliberate break of the button shape, the title size, the tab
line, a dialog's width and its border all still passed the tests. Those six
rows now say "By hand" and name what the test does and does not read. The
Attach sentence no longer claims the picker opens from the keyboard, and the
Projects and Tags name rows say what the earlier ticket did. The leftovers
nobody had a ticket for now sit in the browser-walk ticket.

### After the second review

The second review found one real screen fault: a style line for the Name column
of Game Manage's scoring rules table had been removed as "unused", but the
table builds that class name at run time, so the column shrank. The line is back,
so colours and layout are unchanged, and the count of removed unused lines is now
eight. Ten more rows marked "Met" were not held by any check, so they are now
"By hand" with a note saying what the test does and does not read (row 6.4 is
Open, because the Message form's boxes really are full width). Row 3.2's note
now says what it misses: a button given the wrong kind.
