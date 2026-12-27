## 2026-12-27 — Move Tasks and Projects screens onto the shared text and spacing steps (#358)

The Tasks and Projects screens had sizes and gaps typed out as lengths in the stylesheet. They now use the shared steps (the same small set of sizes every Alphire app uses), each to the nearest step; most are exact, none moves more than about 2 pixels. The safety-net count in the test dropped from 22 to 20 text sizes and 130 to 113 spacing values, so nothing can creep back. Rules shared with other screens (emoji picker, sort button text size) were left for the group that owns them.

Review round 1 fix: the comment box's Preview button had grown from 24px to about 26px tall because the toolbar's padding rule reached it. That rule now skips shared buttons (`:not(.btn)`), so Preview keeps its own small-button size and is back to 24px. The rulebook's note about this button being an exception was removed, since it no longer is one.
