## 2026-12-13 — Record the reviewed commit in the review lane's PASS (#315)

When Dane says "merge", a script called the relay checks that the review's
"PASSED" note names the exact version of the code the reviewer read. That
guards against code pushed after the review. WaveCenter's review lane never
wrote that line, so the relay refused every WaveCenter merge, and four tickets
sat waiting on Dane's word with nothing visible wrong.

The review command now takes `--commit` and writes the line. It checks the
commit against the pull request on GitHub, and refuses (writing nothing) if the
id is malformed, if a PASS leaves it out, or if code was pushed after the
review. The review skill passes the commit on every PASS. Send-backs are
unchanged.
