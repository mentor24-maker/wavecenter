## 2026-11-30 — WaveCenter's own merge lane files catch-up tickets for conflicting PRs (#267)

When Dane says "merge" and the pull request clashes with newer work on `main`, WaveCenter's own merge lane now hands the problem to the build lane instead of stopping. It files one ticket in WaveCenter's queue, "Find out why PR #<n> will not merge". It writes a line on Dane's ticket saying where that work went, and tells him his "merge" still stands. It never files a second ticket while the first is being worked. If the first one is finished and `main` moves again, it files a new one. If a ticket sits a day without the clash clearing, the pass reports it as stuck.

After each merge it makes, the lane also checks every other pull request waiting in Ready to launch against the new `main`. The check uses `git merge-tree`, a merge done in memory that touches nothing. If a waiting pull request now clashes, its fix-up ticket is filed right away, before Dane says "merge". That way the fix starts while he has not looked yet.

Why it matters: before this, a clash would have sat silently once WaveCenter's own lane takes over from the old relay (WC-294). The names, lines and record line match the old relay's, so either relay finds what the other filed and never files twice.
