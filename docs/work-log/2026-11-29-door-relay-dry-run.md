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

**After review (same night).** The review found three gaps, now fixed:

- The tracker sometimes stores a loop's note with markdown's backslashes
  (`\[machine\]`). The dry run now reads those the same as plain notes, so
  a merge already done is never judged again and a refusal already written
  stays quiet instead of being said twice.
- If the tracker hands back a ticket without its comments, the dry run now
  says "could not read" and exits with an error, instead of calling it
  "nothing to do". To Dane, an empty answer and a broken read must not look
  the same.
- A ticket in Ready to launch whose pull request is already merged (an
  earlier merge that never got recorded, or one done by hand) now prints
  "would finish merged", as the old lane does, instead of being left
  stuck. A merge from an earlier round is told apart and left alone.

**Second review (same night).** Three more gaps, now fixed:

- When GitHub holds a merge for a review, the dry run now says so in the
  old lane's exact words ("a required review has not been given", or "a
  reviewer requested changes"), and when GitHub names no rule it uses the
  old lane's full "cannot tell" sentence. Matching the words matters: the
  lane stays quiet when it has already said the same thing, so different
  words would have meant a repeat comment on every pass.
- If the settings file names no operator, the dry run no longer risks
  reading a comment with no author as Dane's "merge". It says it could not
  tell and exits with an error.
- A pull request that conflicts with newer work still gets refused, and the
  line now says the next step, filing a ticket so a build pass fixes the
  conflict, is not on WaveCenter's own door yet. That step is its own
  ticket, WC-306, and the switch to the new lane (WC-294) now waits for it,
  so no conflicting pull request can get silently stuck.
