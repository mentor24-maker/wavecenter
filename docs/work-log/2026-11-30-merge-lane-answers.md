## 2026-11-30 — WaveCenter's own merge lane carries out Dane's answers and close words (#269)

The merge lane WaveCenter is writing for itself could already merge a
ticket when Dane wrote "merge". But two other things he writes on tickets
were still handled only by the old relay, the copy of Spirality's code
WaveCenter is moving off.

The first is **his answer to a question.** When a loop gets stuck, it
moves the ticket to "Needs your input" and posts a question card. Dane
replies on the ticket. The new lane now reads that reply and puts the
ticket where it belongs:

- back in the queue when nothing was built yet
- back to the builder when there is an open pull request
- closed when the work is already merged, or when he said "close it"

It then leaves a short note under his reply marking it used. If he later
parks the ticket there again on purpose, it stays put.

The second is **his close word on a finished ticket.** "Close it" on a
"Ready to launch" ticket now closes it as done, but only once its work is
actually merged. If the work isn't merged yet, the lane says why once and
waits. His word still counts, so the ticket closes on its own right after
the merge.

The lane leaves the same notes the old relay does. A word the old relay
already acted on is never acted on twice, and switching to the new lane
stays a one-word change. On 1,600 test cases, the new rules and the old
relay's rules gave the same decision every time. The new lane isn't on the
schedule yet; switching it on is a separate ticket.

After review, two fixes. The notes the lane leaves under Dane's replies now
show the time in Mountain time, not a raw UTC clock. And if the tracker
accepts a move but the lane cannot read the ticket back (twice), the lane
now says plainly that it can't tell whether the ticket moved and a session
must look. Before, it claimed the ticket was still waiting on Dane and
that a later pass would retry. If the move had in fact gone through, no
later pass would ever look at that ticket.
