## 2026-11-29 — Move a Ready to launch ticket to Live when its pull request merged under another ticket (#256)

Some tickets were stuck in "Ready to launch" for days even though their work
was already on the live site. It happened when a ticket's pull request got
merged under a different ticket's `merge` word: the relay (the step that
merges on Dane's word) only looked for his word on each ticket, found none,
and left the ticket alone. WC-243 had sat that way since 11/26.

Spirality fixed exactly this in its own loop (SP-406). This change copies
that fix into WaveCenter's older copy of the loop, as a stopgap until that
copy is retired (WC-289). Now the relay asks GitHub whether a Ready to launch
ticket's own pull request is already merged; if it is, it moves the ticket to
Live, checks the move stuck, and leaves one "Merged elsewhere" note. A test
run from the branch showed it would close WC-243, WC-267 and WC-268, and
leave everything else as it was.
