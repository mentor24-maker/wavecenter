## 2026-11-29 — WaveCenter's own door records pull requests and review verdicts (#257)

WaveCenter's own door (`npm run wavecenter`) learned the two moves that tie
a pull request to its ticket. `pr-opened` writes the "PR opened" line, with
the estimate of human programmer hours the Reporting page adds up, and
refuses a pull request that does not link back to its ticket or an estimate
outside 0 to 200 hours. `verdict` writes the review's pass or send-back,
refuses if the ticket moved while it was being reviewed, and stops at the
fourth send-back so Dane is asked instead. Both check that what they wrote
actually saved.

Why it matters: this is one more step toward WaveCenter running its loops
through its own door, written for WaveCenter and talking to the tracker
only through its public API, instead of an old copy of Spirality's code.
The lines it writes are the same ones the old door and the merge step
already read, and a test proves the old readers read them, so nothing
downstream notices the change.
