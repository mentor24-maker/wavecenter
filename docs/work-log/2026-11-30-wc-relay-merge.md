## 2026-11-30 — WaveCenter's own merge lane merges on Dane's word and marks done (#265)

WaveCenter's own merge lane can now merge. Until today it could only say
what it *would* do. Now, when Dane writes `merge` on a ticket waiting in
Ready to launch and every check holds, it runs WaveCenter's own safety
step first (the account emails and the live database changes), merges
the pull request, records the merge on the ticket, moves the ticket to
Live and marks how it ended as "done". Each of those is read back, and
one that did not save is said out loud.

When something is in the way (a red check, a conflict, the safety step
failing), it says so on the ticket once and keeps Dane's word standing,
so the merge happens on its own the moment the problem is fixed. His word
is never used twice.

It also finishes tickets whose work already went in another way, like
WC-243, whose pull request merged under a different ticket's word and
was left waiting.

The nightly schedule still uses the old merge lane; moving it over is
its own ticket.
