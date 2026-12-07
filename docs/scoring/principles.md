# Principles

[← Scoring wiki](README.md)

## Everything a member does is scored

The canon makes this the defining commitment of a DEO: "every act of
engagement, from passive content consumption to software development to
governance itself, is captured, valued, and accrued to the member who
performed it" (`docs/canon/deo-whitepaper.md`, Abstract). The game layer is
"woven into the technical substrate rather than bolted on [...] nothing a
member contributes goes unaccounted for" (canon, "Engagement and
Intelligence").

Dane, 2026-10-27: "nothing happens within WaveCenter that isn't tracked and
scored" (`docs/DATA_MODEL.md`, "The game layer").

## Two types of score: granular and globular

Dane, 2026-11-01 (`docs/GRANULAR_SCORING_ALGORITHM.md`, "What Dane asked
for"):

> Granular scores are like those currently listed in the game layer. They
> are assigned for tiny, mechanical actions that can be discretely
> identified and tracked. They register automatically and don't require any
> thought on the part of the user. Globular scores are the kind like
> determining the value of a given task.

- **Granular**: one value per *kind* of action ("voted on a task" is worth
  N), recorded automatically. See [Granular scoring](granular.md).
- **Globular**: a value that needs thought to assess "accurately and
  defensibly against other globular scores", such as what a task is worth
  (`docs/DATA_MODEL.md`, "Granular and globular scores"). See
  [Globular scoring](globular.md).

**The two scales are about 10 to 1.** Dane, 2026-12-06: "I think the
proportion should probably be at least 10:1 in terms of Task oriented vs
granular." Granular values run 1 to 12 points each; a task's points run
8 to 1,000 (every task value was multiplied by 20 that day, WC-328). "The
proportion really is fairly arbitrary for now. We just need to be in the
right range." The multiplier is one number in the code,
`TASK_POINTS_SCALE` in `core/taskFactors.ts`.

To watch the proportion, the Admin page (`/admin`) shows every signed-in
member one line, "Task points ÷ automatic points": all members' finished
task points divided by all members' engagement points (WC-330).

## Scores grow with the complexity of the engagement

Dane, 2026-11-02, asking for this wiki:

> 'create a task' could have lots of different factors that adjust the
> value of that task being created. It will fractal out. And generally
> speaking, as it fractals out, it will be getting into value-add, and
> bigger numbers. So the size of scores increase with the complexity of the
> engagement. This means that the granular points scored through the
> automated 'machine level' will be minimal to the totals scored through
> higher level engagement through the globular scores. So we don't need to
> nail it at this level. They just need to make sense relative to each
> other.

What this means in practice:

- **"Fractal"**: one simple action, such as making a task, can later split
  into many factors that each adjust its value. The scoring system will keep
  branching like that as WaveCenter grows, which is why this wiki is built
  to grow too.
- **Granular points are small.** A granular action scores 1 to 12
  (`docs/GRANULAR_SCORING_ALGORITHM.md`, "The formula"). Most of a member's
  total is meant to come from globular scores, the thought-through value of
  real work.
- **Granular points only need the right order**, not exact worth: finishing
  a task well above making one, making one above deleting one
  (`docs/GRANULAR_SCORING_ALGORITHM.md`, "Granular points are small on
  purpose").

## Every action scores something

Dane, 2026-11-02: "I want a floor of 1 point. Every single action scores
something." (`docs/GRANULAR_SCORING_ALGORITHM.md`, "Why farm risk is not in
the formula").

## Every form of engagement earns points

Dane, 2026-11-12, on whether chatting should earn points (in a chat
session, recorded on ticket WC-171, "Nobody can read why every engagement
earns points: write Dane's reasons"):

> I see every form of human engagement as inherently valuable and so it
> should receive automatic scores. Your presupposition that people trying to
> game the system to score points isn't valid for at least a couple reasons:
> The membership of WaveCenter will be selected to be motivated to produced
> value and results. We will be aggressively screening out the kind of
> people who want to game the system. Also, at the mechanical level, the
> point levels are so low that it is a waste of time to try to maximize
> them. The increase in point values associated with substance and quality
> will be huge. Third, the system will look for signs of trying to game the
> system and actively penalize that type of behavior. Let's create a ticket
> to document these ideas.

What this means in practice:

- **A new kind of action gets a granular scoring rule by default.** Sending
  a chat message is the first case: it is a form of human engagement, so it
  earns automatic points like any other action.
- **"It could be gamed" is never a reason to leave an action unscored.**
  Dane's three reasons why are set out one by one in
  [Anti-farming](anti-farming.md), "Why gaming is not a reason to leave an
  action unscored".

## Members set the values, in the end

The canon says values are set "through a **continuously voted valuation
repository** [...] so that the value attributed to each form of engagement
gravitates toward it's natural level much as prices do in markets" (canon,
"Engagement and Intelligence"). Today an admin sets them. Since 2026-11-27
members vote on what each action is worth, on the Game page
(`scoring_rule_votes`; `docs/SCORING_GAME_PLAN.md`, sub-task 6): their
average is shown beside the admin's value, but it does not count yet. What
an action earns is still the admin's value until Dane decides how the votes
count in it.

## In-person engagement is valued highest

"In-person engagement is valued at the highest levels of the game layer"
(canon, "Trajectory: URL > IRL"). WaveCenter records no in-person action
yet, so the top of the granular scale is left free for one
(`docs/GRANULAR_SCORING_ALGORITHM.md`, "The formula").

## Humans have the final say

AI may draft scores, but the DEO "holds the AI accountable through
multi-model consensus, auditable parameters, and the standing rule of human
primacy over every automated decision" (canon, "Operations and
Infrastructure"). Every granular factor score today was drafted by Claude
for Dane to approve, and nothing calls an AI while WaveCenter runs
(`docs/GRANULAR_SCORING_ALGORITHM.md`, "Dane's answer").
