## 2026-12-26 — Show results on WaveCenter's member screens in one message strip (#345)

Until now every screen printed its own notes and errors in its own place, and a
success looked like ordinary grey text. Dane chose to build this in four slices;
this is the first: Proposals and Members, plus the shared parts.

What changed: a message strip now sits between the header and the page. An error
stays until you close it with ×; a success closes by itself after four seconds.
If a new message pushes an error out of the strip, the error is written again
next to the form it came from, so a failure is never lost. Each message says
which proposal or person it is about ("Proposal “Idea” added.", "Ann’s role saved
as Admin."). The strip sticks to the top of the window, so a save far down a
long list still shows its result without moving the page.

The rule for showing and clearing lives in one small file with its own tests, so
the Projects, Teams and Tasks screens (WC-394, WC-395, WC-396) can use the same one.

**Review round 1.** The "Saving…" line on Members now shows at once (it was
being held back until the save ended). An error whose form or row has gone
(cancelled, deleted, filtered away) is now drawn by the message strip itself,
so it is never lost. The strip no longer pushes the page down, and a score
token no longer scrolls the reader to the top when the total is out of sight.
