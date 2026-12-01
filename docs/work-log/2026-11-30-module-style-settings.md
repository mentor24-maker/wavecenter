## 2026-11-30 — Allow formatting content cells in website manager (#274)

Dane asked for "a basic set of style settings for every module, similar to
how Starcaster does it": background, borders, padding, margin and alignment.

Every module in the website manager (heading, text, picture, button,
leaderboard and the rest) now has a **Style** group in its settings panel.
It can have a background colour, a border with its own width, colour and
rounded corners, space inside it on each side, space above and below it, and
its own alignment, or follow its section's. The module is drawn in a box with
that style, and the same code draws it in the editor, the phone, tablet and
desktop preview and the public page, so all three always match.

Pages made before this change look exactly as they did: a module with no
style is drawn as before, with no box. Only plain colours and whole numbers
of pixels in set limits can be saved, so nothing typed into a style can
change the page in ways nobody intended. A value that breaks those limits is
refused in plain words when saving, and nothing is saved. The list of unsaved
changes now names a style change too.
