## 2026-12-23 — WaveCenter's lanes move to the other Claude account at the cutoff (#332)

Until now, when a lane found its Claude account at the usage cutoff it simply
slept until the reset, even though a second Claude account sat unused. Now the
lane's runner looks at every stored account (the Doppler secrets named
`CLAUDE_CODE_OAUTH_TOKEN_<ACCOUNT>`), starts with the one `CLAUDE_ACCOUNT`
names, and checks its usage. If it is at the cutoff, the runner notes that in a
small shared file in the log folder (account names and reset times only, never
a token) and tries the next one. Only when every account is over does the lane
sleep, until the earliest reset. A pass that Claude's own limit closes marks
its account out the same way. With no accounts stored, nothing changes. The log
line under each START now says which account the pass signed in to.

**Rework (review found a gap):** the check for "Claude's own limit closed this
pass" looked for wording Claude does not print on the Mini. It now matches the
real lines ("You've hit your weekly limit · resets 5pm (America/Denver)", the
session form, and the dated form), reads the reset time from them, and only
counts a line that starts with Claude's wording, so a report that quotes one
does not mark an account out. The "every account is out" line no longer claims
a 95% cutoff unless this pass actually learned it.

**Second rework.** Two fixes after review. When every account was already
marked out, the lane slept on that note alone, so turning the usage check off
or raising the cutoff changed nothing for days. Now it checks the account that
resets earliest once, and only sleeps if that check still says it is over. And
a pass that Claude closed seconds before its reset time no longer marks a
freshly reset account out for a whole day.

Third rework (#332): after a pass Claude's limit closed, the log line saying when the account comes back used to run a stray usage check and print its verdict instead of the time; it now prints the time (`5:04 PM MT`) and starts no extra Claude run. A dated reset that passed seconds ago no longer rolls a year ahead, and the "tomorrow" roll is exact on the nights the clocks change.

Round 4 (#332): one of the new tests read the real clock, so it would have failed every day from 5:00 to 6:00 PM and from 11:20 PM to 12:20 AM Mountain time. The runner now accepts a pinned clock (`CLAUDE_ACCOUNTS_NOW`, unset on the Mini) and the tests pin it, including inside both of those windows. No behaviour on the Mini changes.
