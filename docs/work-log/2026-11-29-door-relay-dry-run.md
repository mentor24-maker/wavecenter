## 2026-11-29 — WaveCenter's own merge lane does a dry run that writes nothing (#263)

The merge lane is the machine that merges a pull request once Dane writes
"merge" on its ticket. Until now WaveCenter borrowed it from the old copy of
Spirality's code. Dane chose (WC-278) to have WaveCenter write its own, and
this is the first, safest piece: a **dry run**.

`npm run wavecenter -- relay --dry-run` looks at every ticket waiting in Dane's
two statuses. For each one it prints a single line saying what it *would*
do: merge, or refuse and which check stopped it, or nothing to do. It
changes nothing on the tracker and nothing on GitHub. Without `--dry-run`
it refuses outright, so nothing can merge from this piece by accident.

Why it matters: before the new lane is ever allowed to merge, its answers
can be laid next to the old lane's, ticket for ticket. On the Mini tonight
both printed exactly the same line for the one waiting ticket. The next
pieces (WC-291 merging, WC-292 the "main moved" notes, WC-293 Dane's answers)
build on these same checks, and WC-294 switches the schedule over.
