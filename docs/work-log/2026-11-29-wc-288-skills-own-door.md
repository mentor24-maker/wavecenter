## 2026-11-29 — WaveCenter's skills and docs switch to WaveCenter's own door (#261)

The lanes do what their skill files tell them, and until now those files sent every ticket move through the old door: Spirality's code, copied into `loop/`. Over the last few tickets WaveCenter built its own door, written for WaveCenter and talking to the tracker only through its API. Every command the lanes use got a twin there with the same output.

This change is the switch. Every place a skill or a loop doc says `npm run clickup -- <command>` now says `npm run wavecenter -- <command>`. The relay (the merge lane) and a few commands no lane uses still go through the old door until the merge-lane ticket. The old door stays in place as a fallback.

A new check in `npm run verify` makes the switch stick. If anyone puts a line back that sends a lane through the old door for a command the new door has, the build turns red and names the line.

After the merge, WC-304 checks the first real build, review and intake passes and confirms each one ran on the new door.
