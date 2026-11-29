## 2026-11-28 — Every ticket WaveCenter files carries its Type and who started it (#242)

The tracker can label each ticket with a **Type** (feature, fix,
operational or documentation) and **who started it** (Dane, another
member, or an agent), and the ticket before this one gave WaveCenter its
own door to set those labels. Until now nothing used it, so most tickets
said "Type: none", and a report could not tell new work from fix-ups.

Now each of WaveCenter's four lanes that files tickets (spec, intake,
build follow-ups and hand-off) sets both labels right after it files one,
and treats a refused write as a failed filing it must report. When Dane
replies "make it a fix", the build lane changes the Type before it builds.
The hand-off lane is told who owns the task, so a ticket from Dane's own
list says "operator" and one from another member says "client". The four
Types are explained once in `docs/LOOP_ENGINEERING.md`, in WaveCenter's
words.

This ticket was the first to get its labels the new way: it now reads
Type "feature", started by "operator".
