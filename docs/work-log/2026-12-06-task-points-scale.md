## 2026-12-06 — Raise task point values about 20 times so tasks outweigh automatic points (#290)

Task points averaged about 7 against about 13 automatic points per task, so
the clicks around a task earned more than the creative work. Dane asked for
at least 10 to 1 the other way ("The proportion really is fairly arbitrary
for now. We just need to be in the right range."), so every task point value
is now 20 times what it was.

What changed, in plain terms:

- The AI's score for a task now uses "× 4" where it used "÷ 5", so it runs
  from 8 to 1,000 instead of 1 to 50. The number 20 lives in one place in the
  code (`TASK_POINTS_SCALE`).
- One database migration does the rest in a single step: it works each old AI
  score out again with the new formula, multiplies every owner's score, every
  task's points and every member's points vote by 20, and lets open tasks
  recompute their final score. The old values are kept in side columns until
  Dane has looked. Running it twice changes nothing the second time.
- The task page, the admin page, the design document and the scoring wiki all
  show the new scale, with Dane's reason and the date.

Still to do after the merge: rerun Dane's AI-rating backfill so his tasks are
rescored on the new scale. The "Task points ÷ automatic points" line on the
Admin page was left out to keep this one reviewable.

Review fixes: the worked examples in the code now match the design document;
the migration stops with a plain message naming any value too big to multiply
by 20; members can no longer write the kept old values (a trigger refuses it
out loud); the migration was renamed to a later time so it does not clash
with the social-links migration that merged first.
