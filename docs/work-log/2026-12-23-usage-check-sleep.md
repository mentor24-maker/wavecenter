## 2026-12-23 — Turn on the usage check so lanes switch Claude accounts (#331)

WaveCenter's lanes now check how much of the Claude account is used before
each pass starts, and stop at the cutoff. Until now they never looked: since
WaveCenter began running its own runner on 2026-12-18, a pass kept using the
account until Claude's own limit stopped it, while the other projects stopped
at the cutoff on the tracker's Settings page. Because every project spends the
same accounts, that cutoff only protects them when every project respects it.

What changed: a small new check (`scripts/lib/usageCheck.mjs`, all WaveCenter's
own code) makes one tiny Claude run with the same sign-in the pass will use and
reads the five-hour and weekly usage. Both lane runners run it before starting
Claude, but only while `"usageLimitSleep": true` is in `spirality.project.json`.
Under the cutoff the pass starts. At or over it, Claude does not start; the log
gets a `SKIP` line and the lane sleeps until that window resets (the main runner's sleep
ends early on a wake file; the hand-off runner naps in turns and checks again). If the check cannot tell for any reason, the pass runs
as before, so a broken check can never idle the lanes. With the setting
removed the runners behave exactly as they did. Each pass logs one
`usage check:` line, so it is easy to see working.

Not in this change: moving to the other Claude account instead of sleeping
(WC-374), restarting the lanes so they pick up the new runner (WC-373), and
setting the cutoff to 97 (WC-372).
