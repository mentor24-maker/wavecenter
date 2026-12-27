## 2026-12-27 — Add a check for every By hand row of the WaveCenter rulebook table (#356)

The rulebook table in `docs/ALPHIRE_UX.md` had many rows marked "By hand",
meaning someone had done the work but nothing would notice if it came undone.
This adds one new test file, `scripts/lib/alphireByHand.test.mjs`, that reads the
stylesheet and the screens' code and fails when a rule breaks: button kinds and
heights, the title and the line under it, tabs, form box widths and style, sort
buttons, dialog widths, layouts that live only in a phone breakpoint, and images
and clickable elements. About 20 rows moved to Met. Five stay "By hand" with a
written reason, because they are judgements (is this sentence an error message
that says what happened?) that no test can make. Where a screen does something
on purpose that the rule would flag, the test names it with its reason, and a
name nobody needs any more fails the test, so those lists only shrink. No screen
changed.

**Review round 1.** The review broke the rules on purpose and found four
checks that missed real breaks. Now: a Save or Delete button is read even when
its words sit inside `{pending ? "Saving…" : "Save"}`; a dialog must be as wide
as its words, and the three that keep a fixed width are named with their
reasons; any rule ending in `h1` that resizes the title is caught; and each
named exception (`OWN_H1`, `FILLS_ITS_HOLDER`, `FIXED_WIDTH_DIALOGS`) fails the
test once it is stale. Each fix has a small test that feeds the check a bad
example. Nothing about how a screen looks changed.
