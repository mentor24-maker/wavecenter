## 2026-11-30 — WaveCenter's own merge lane merges on Dane's word and marks done (#265)

WaveCenter's own merge lane can now merge. Until today it could only say
what it *would* do. Now, when Dane writes `merge` on a ticket waiting in
Ready to launch and every check holds, it runs WaveCenter's own safety
step first (the account emails and the live database changes), merges
the pull request, records the merge on the ticket, moves the ticket to
Live and marks how it ended as "done". Each of those is read back, and
one that did not save is said out loud.

When something is in the way (a red check, a conflict, the safety step
failing), it says so on the ticket once and keeps Dane's word standing,
so the merge happens on its own the moment the problem is fixed. His word
is never used twice.

It also finishes tickets whose work already went in another way, like
WC-243, whose pull request merged under a different ticket's word and
was left waiting.

The nightly schedule still uses the old merge lane; moving it over is
its own ticket.

**After review sent it back (same day):** four safety gaps closed.
A mistyped option such as `relay --dryrun` now stops with an error
before anything is read, instead of running a real pass that merges.
The ticket is read again after the safety step finishes, so if Dane
moves it while the step runs, nothing merges and a note says the step
already ran. A refusal is worded the same every time, so a changing
error message from GitHub no longer posts the same refusal over and
over (GitHub's own words go in the note). And when the safety step
passed but the merge itself then failed, the note now says plainly
that the live site may be ahead of the code on `main`. A broken
safety-step setting is now refused rather than quietly skipped.

**Second send-back (same day):** four more fixes. The small pieces
that run the safety step and read its result were too close to
Spirality's own code, against Dane's rule that WaveCenter writes its
own; they are rewritten from scratch, keeping only the names and words
other parts depend on. When a merge succeeded but moving the ticket
failed, a later pass used to call it "merged elsewhere, with no word
from Dane", which was false; it now sees its own record and only
finishes the move. A hiccup from GitHub (a 502, a rate limit) while
catching a branch up with `main` is no longer told to Dane as a
conflict; it is tried again next pass. And a pull request aimed at any
branch other than `main` is refused before anything runs, so the lane
can never mark work Live that never reached the live site. Smaller:
the merge is always pinned to the exact commit whose checks were read,
a second `merge` written mid-step is described honestly, and a crash
message no longer claims nothing was written.

**Third send-back (same day):** four more fixes. When GitHub's merge
tool reports an error, the lane now asks GitHub whether the pull request
merged anyway (it can, when only deleting the branch failed) instead of
telling Dane "refused" about work that is already on `main`. When Dane
writes `merge` twice, the merge now marks both as used, so the older one
cannot linger into the ticket's next round and block it. If the ticket's
pull request changes while the safety step runs, nothing merges, because
the step checked the old one. And a merged pull request whose target
branch GitHub did not name is no longer assumed to have gone into
`main`. Smaller: the merge note says only what was actually checked,
times in notes are in Mountain time, where a ticket goes is read from
its description as it is at the move, and when Dane has moved a ticket
mid-pass the lane no longer promises a later pass will finish it.
