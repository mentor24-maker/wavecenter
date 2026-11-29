## 2026-11-28 — Give older WaveCenter tickets a Type, Started By and How It Ended (#245)

Tickets filed from now on carry three labels: what kind of work it was
(feature, fix, operational, documentation), who started it (Dane or an agent),
and how it ended (done, dropped, duplicate, test). The 295 tickets filed before
that had none, so a report could only count new work.

This adds a table in the repository listing every one of those tickets with
its three labels and a short reason, and a command that compares the table
with the tracker. On its own the command only shows what it would change; with
`--apply` it writes the labels and checks each one stuck. A label someone set
on purpose is never written over unless the table says so. Run on the real
tracker without `--apply`, it found 278 tickets to fill and nothing refused.
The real fill runs after this merges, as its own ticket (WC-296).
