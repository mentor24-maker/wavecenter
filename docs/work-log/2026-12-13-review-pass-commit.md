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

### Review round 1 fixes

- The review skill now tells the reviewer to pass the pull request's own head (`git rev-parse origin/<branch>`), not the worktree's HEAD. After merging `main` into the review folder, HEAD is a local commit GitHub has never seen, so the door would have wrongly said "something was pushed after the review".
- A PASS on a ticket read back with no comments now stops with exit 1 and writes nothing, instead of being treated as "no pull request recorded".
- The command's usage text and `docs/LOOP_ENGINEERING.md` now show `--commit`.

### Review round 2 fixes

- The "not a 40-character commit id" message still told the reviewer to run `git rev-parse HEAD`, the command round 1 ruled out. It now says to run `git fetch` and then `git rev-parse origin/<pr-branch>`.
- A review note that carries its own hand-typed `Reviewed commit:` line is now refused on every verdict, not only when `--commit` is given, so an unchecked commit line can never be posted.
- Correction to the PR's first description: the Mini's review lane runs the Spirality plugin's `loop-review` skill, not this repository's copy. This pull request makes a PASS with a commit possible in WaveCenter's own command; the skill edit here is not what the Mini lane reads today.
