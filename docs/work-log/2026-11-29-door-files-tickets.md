## 2026-11-29 — WaveCenter's own door files new tickets and joins them to tasks (#251)

Every piece of work starts as a WaveCenter task and then a ticket on the
tracker. Filing that ticket, and joining it back to its task, still ran
through the old copy of Spirality's code that WaveCenter carries in `loop/`.
Dane wants WaveCenter and Spirality kept clearly apart, so this moves both
onto WaveCenter's own door, which talks to the tracker only through its API.

- `npm run wavecenter -- task` now files a ticket, reads it back and prints
  exactly what the old `npm run clickup -- task` printed, so the skills can
  switch over later by changing one word. If anything about the ticket did
  not save (its name, status, tags or text), it says so and fails.
- The commands that join a ticket to its task, and the one that brings
  finished tickets back to their tasks, use the same door. The file that
  holds them no longer borrows anything from the old copy.
- ClickUp, the tracker before November 9: none of the 87 tasks that still
  point at a ClickUp ticket is open, so the hand-off no longer reads ClickUp.
  The Evolution pictures still look up Dane's words on some old ClickUp
  tickets, so a small read-only ClickUp reader, written for WaveCenter, stays
  for that one job.

Checked for real: one test ticket (WC-298) was filed with the new command,
joined to its task, then closed as a test; the hand-back decisions for all
15 open hand-offs came out the same as before; and the Evolution reader's
output matched the old one byte for byte.
