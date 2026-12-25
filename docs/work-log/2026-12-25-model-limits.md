## 2026-12-25 — Running out of one Claude model marks the whole account out for every WaveCenter lane: hold back only the lanes that use that model (#334)

When Claude said "You've hit your Fable limit", WaveCenter's lanes treated the
whole Claude account as used up, even though Sonnet and Opus on that account
were fine. Now the lanes tell the two kinds of limit apart. A limit on one
model holds back only the lanes running that model, on that account; the same
lane tries the other account first. If the model is out everywhere, the lane
writes one skip line naming the model and the time it is back, and looks again
within its normal wake time, so changing its model in Settings takes effect.
Weekly, session and 5-hour limits still close the whole account (the 5-hour
wording was being missed before). Each pass now logs which model it will use.
No lane changes its model on its own.
