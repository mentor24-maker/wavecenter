## 2026-11-29 — WaveCenter's own door writes comments, descriptions and tags, read back (#249)

WaveCenter's own door to the tracker, the one written for WaveCenter rather
than copied from Spirality, could already read tickets and the queue. Now it
can make its first writes: post a note on a ticket, replace a ticket's
description, and add or remove a tag. None of them moves a ticket between
statuses; those come later, each in its own ticket.

Every write is checked by reading the ticket back straight afterwards. If the
note, the description or the tag is not there, the command says so and fails,
instead of reporting success for something that did not save. An empty note
or description is refused before anything is sent. A tag change is careful
not to wipe a tag someone else added at the same moment.

The commands look and answer exactly like the old ones (`npm run clickup --
comment` and so on), so when the loops switch over to WaveCenter's own door,
it is a change of one word. This pass posted one real note on WC-278 with the
new command, and it read back as the newest comment.
