## 2026-12-21 — Loop guide still says WaveCenter's lanes run Spirality's code: correct it (#327)

The loop guide told every session that WaveCenter's build, intake, review and
merge lanes were still running Spirality's code. They are not: they were
reinstalled from WaveCenter's own folder on 2026-12-18. The paragraph now says
that, keeps the 2026-12-11 takeover as one sentence of history, and says what
guards against a repeat: Spirality's installer will not replace these lanes
unless told to with `--take-over`. It can refuse outright, but that needs a line
in WaveCenter's settings file which is not there yet; WC-369 adds it. Only the
guide changed; no script, lane or setting did.
