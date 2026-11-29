## 2026-11-29 — WaveCenter's own door lists the queue and tells what waits on Dane (#248)

The build and review lanes start every pass with two questions: "what is
the next job?" (`queue`) and "is this ticket really waiting on Dane?"
(`waiting`). Until now only Spirality's door could answer them. WaveCenter's
own door, the one written for WaveCenter that talks to the tracker only
through its API, now answers both, as `npm run wavecenter -- queue` and
`npm run wavecenter -- waiting`.

They print the same lines and give the same answers as the old commands.
That was checked side by side on the live tracker: the same queue, the same
fifteen "skipped, still waits on another ticket" lines, and the same verdict
on the tickets in Dane's two statuses. So when the skills switch to the new
door later, it is a change of one word.

The rule "this ticket waits on that one" is now written once in WaveCenter's
door, so the next step (claiming a ticket) will use the same one. Nothing
here changes a ticket; both commands only read.
