## 2026-12-23 — Turn on the usage check so lanes switch Claude accounts (#331)

WaveCenter's lanes now have the usage check switched on. Before, a pass kept
using the Claude account until its limit stopped it. Now each pass checks
usage first and, at the cutoff, moves to the other stored Claude account, as
the other projects already do. This is one setting line in
`spirality.project.json` (`"usageLimitSleep": true`); no app code changed.
The cutoff itself (97%) is still Dane's to set on the tracker's Settings page.
