## 2026-12-26 — Show Teams screens' results in WaveCenter's message strip (#347)

Second slice of the message-strip work (WC-386 was the first): the Teams page now
uses the same strip as Proposals and Members instead of printing its own notes.

What changed: saving, editing, deleting and adding or removing a member on a team,
and planning, changing, deleting or answering a meeting, now show their result in
the strip at the top. Each message names its thing ("Team “Design” saved.",
"Standup: saved.", "Your answer to “Standup” is saved: Accepted."). An error stays
until you close it; a success closes after four seconds. If a save succeeded but an
invitation did not reach someone, that message is kept like an error, so the
names it lists are not lost after four seconds.

The meeting pop-up covers the page, so a strip behind it would be hidden. While the
pop-up is open the strip is drawn inside it (and the page strip steps aside), so a
failed save is always seen, once. Closing the pop-up hands any message back to the
page strip. Standing facts (a list that could not load, why a member can't be added)
stay in the page.

Checked in a real browser on a production build against the local test database
with made-up data, in light and dark: failed and good Create, Edit, Add member,
Delete team, and failed and good Plan meeting and Delete meeting. Each showed its
named message every time.

### Review round 1 (2026-12-26)

Four things the review found are fixed: a refused meeting save now shows its message at the top of the pop-up even when scrolled down; "Saving…" lines now appear while a save runs; an old error clears once the same meeting saves; and planning another meeting no longer wipes the first one's "who was not emailed" message.
