## 2026-11-29 — WaveCenter's own door claims tickets safely and hands back stranded ones (#258)

The build lane takes a ticket by "claiming" it: it moves the ticket into
Building so no other pass takes it too. Two things can go wrong. Two passes
could grab the same ticket, and a pass that dies part-way leaves its ticket
in Building, where nothing ever picks it up again.

Today the old door (`npm run clickup`) guards against both. This change
gives WaveCenter's own door (`npm run wavecenter`) the same two commands,
written for WaveCenter and talking to the tracker only through its API:

- **claim** takes only a ticket that is waiting to be built, refuses one
  that still waits on an unfinished ticket, and refuses the write if the
  ticket moved in the meantime. When the build lane itself claims, it leaves
  a small note on disk (the "claim marker") naming the ticket.
- **pass-reconcile**, the first thing every build pass runs, reads that
  note. If its ticket is still stuck in Building, the pass that took it is
  gone, so the ticket goes back in line, with a comment saying when it was
  claimed and which unfinished work folder it may have left. Nothing is
  deleted.

Handing a ticket on (`status`, `ask`) now removes the note. Both doors use
the same note in the same place, so switching from one to the other later
strands nothing. Nothing switches over yet: the skills keep using the old
door until their own ticket.
