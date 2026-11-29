## 2026-11-28 — Closed WaveCenter tickets record how they ended, not only a tag (#244)

A ticket that is dropped still closes as `Live`, so on its own it looks like
finished work; only a small `wont-do` tag said otherwise. The tracker has a
proper field for this, How It Ended (done, won't do, duplicate, test).

Now WaveCenter uses it both ways. When a WaveCenter lane closes a ticket
without building it (a second ticket for the same task, or one that must not
be built), the skill says to set How It Ended as well as the tag. And when the
hand-back sync finds a finished ticket, it reads How It Ended through
WaveCenter's own door: "won't do" or "duplicate" puts the member's task back
on their list with a note, the same as the tag does. Older tickets that only
have the tag behave exactly as before. If the ending cannot be read, that
task is left alone and the failure is logged, so a dropped ticket is never
counted as done by mistake.
