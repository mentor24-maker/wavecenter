## 2026-12-26 — Show Projects screens' results in WaveCenter's message strip (#346)

This is the second of four slices (the first, #345, built the strip for
Proposals and Members). It moves the Projects screens onto the same strip.

What changed: adding a project or tag, deleting one, setting a project's parent
or adopting a sub-project, adding or removing a tag on a project, editing a
project or tag, starting a thread, and posting, editing or deleting a reply now
all report in the strip at the top of the page. Every message names its thing
("Project “Garden” added.", "Tag “Rain” removed from “Garden”."). An error stays
until you close it; a success closes after four seconds. A failed save still
says it failed, and an error pushed out of the strip is written again beside its
form. Messages that used to be small grey notes beside each form are gone, so no
result shows twice. Standing facts (a list that could not be loaded, an empty
table, "Showing 2 of 5 projects") stay in the page.

One thing outside Projects: team discussion boards share the thread boxes, so
`TeamShell` now carries the strip too. Everything else about Teams is the next
slice.

Checked on a made-up member against the local test database in a real browser,
light and dark: add, delete, blank-name failures, adopt, tags, threads, replies
and edit forms each showed their message at the top.

Send-back fix (review round 1): "Saving…" never showed while a save ran, because
React holds back a transition's own updates until it ends. Each save is now
started just before the transition and awaited inside it, the way the Members
role picker does it, and an edited post got its own "Saving…" line. Checked by
`npm run verify`; the reviewer's slowed-save browser walk is the real check.
