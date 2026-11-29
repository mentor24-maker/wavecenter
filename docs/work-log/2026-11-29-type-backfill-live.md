## 2026-11-29 — Fill the older tickets' Type, Started By and How It Ended live (#247)

The last pull request (WC-277, #245) wrote down, in a table in this
repository, what kind of work every older WaveCenter ticket was (its Type),
who started it, and how each closed one ended. It only did a practice run.
This step wrote those labels onto the real tickets in the tracker.

- Practice run first: 278 tickets would change, 18 already right, none
  refused, and no ticket was missing from the table.
- The real run: **278 written, 18 unchanged, 0 refused** (296 tickets).
  Every write was read back from the tracker.
- A second practice run straight after found nothing left to change, and
  WC-10 now reads Type: feature, Started By: operator, How It Ended: done.

Why it matters: Dane's reports can now sort every WaveCenter ticket, old and
new, by what kind of work it was and how it ended. No code changed; this
pull request only carries the log entry.
