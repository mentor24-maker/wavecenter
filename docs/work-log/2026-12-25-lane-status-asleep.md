## 2026-12-25 — Show sleeping lanes as asleep in the lane status command (#339)

The lane status command used to say "a pass is working" for every lane that was
switched on, even one that was only resting between passes. That sent people
waiting for lanes that were already idle, or restarting ones that were busy.
It now says "asleep between passes" with the time the next pass is due, or "a
pass is working", or plainly "cannot tell". It works it out from what the lane
is doing (resting lanes run only a sleep timer) and from the last line of its
log. The handoff lane's note about wake files now says it ignores them, which is
true. The restart guide uses the new wording.
