## 2026-11-28 — Apply task scoring algorithm to Dane's scores (#234)

Dane's Game > My Points showed 948 points over 148 tasks, many of them 0. The
reason: the AI only ever rated open tasks, and a finished task's points are
locked, so his finished tasks never got an AI score. He asked the AI to set
the value of all his tasks, and chose "A": the AI alone decides, his own
numbers left out.

This adds a one-time backfill, `npm run ai-rating:backfill`. It has the AI
rate every task Dane owns, finished ones included, ten at a time, keeping
both models' reasons. Then one database step, which only the server's key
can run, clears Dane's own score on each rated task and sets its points to
the AI score (averaged with other members' votes, where there are any). That
works on finished tasks too. Nobody earns engagement points from it, no
finished date moves, every changed task is marked "ai-rating-backfill", and
the report lists each task's old and new points plus Dane's old and new
totals. Running it again changes nothing, and nobody else's tasks are
touched. The regular AI rating lane still rates open tasks only.

It was tried for real on the private test database with the Mac Mini's
Claude sign-in. It runs on live after the merge, from the Mini.

Review sent it back once, and three things were fixed. First, the database
step now only touches tasks whose AI rating is current. Before, a finished
task rated back when it was open, whose new rating then failed, would have
lost Dane's score and been set from the old rating; now it is left exactly
as it was until a later run rates it. Second, a task whose rating failed
still shows its title to its sub-tasks while they are rated, so their
ratings stay correct. Third, the report now leads with the total of Dane's
finished tasks, the same number Game > My Points shows (948 today), and
gives the all-tasks total separately, labelled.
