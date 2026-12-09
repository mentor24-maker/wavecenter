# How scoring works: a guide for new members

[← Scoring wiki](README.md)

This page explains, from the beginning, how WaveCenter turns what you do into
points. You don't need to read anything else first. The other wiki pages go
deeper on each part, and the sources are listed at the end.

This guide describes scoring as it works on 2026-11-29. Some parts are still
being decided. Those are marked, and listed together under "What isn't
settled yet".

## The idea in one paragraph

WaveCenter is a DEO, a Decentralized Engagement Organization. Its central
promise is that "every act of engagement [...] is captured, valued, and
accrued to the member who performed it" (the DEO whitepaper). In practice,
nothing you do in WaveCenter goes unnoticed: making a task, voting, chatting,
finishing work. Each of these is recorded, given a value in points and
credited to you. This part of WaveCenter is called the **game layer**. It is
built into the foundation of the platform, not added on afterwards.

## Two kinds of points

| | Granular points | Globular points |
|---|---|---|
| **What for** | Small, everyday actions: voting, commenting, attaching a file, making a task | Real work, judged with thought: what a finished task is worth |
| **How they're set** | One fixed value for each *kind* of action | Each task gets its own value |
| **Who decides** | Admins set the values, using a formula | Three voices: the task's owner, an AI and the other members |
| **Size** | 1 to 12 points each | 8 to 1,000 points per task, typically |
| **When you get them** | Instantly, as you act | When the task is finished |

The names come from Dane, WaveCenter's founder: granular scores are "for
tiny, mechanical actions that can be discretely identified and tracked. They
register automatically and don't require any thought on the part of the
user. Globular scores are the kind like determining the value of a given
task."

**Most of your total is meant to come from globular points.** Granular
points are deliberately small. In Dane's words, the points for everyday
actions "will be minimal to the totals scored through higher level
engagement". The way to score well in WaveCenter is to do real, valuable
work, not to click a lot.

## Granular points: everyday actions

### Every action earns something

Each kind of action has a fixed value. WaveCenter tracks over forty kinds
today, from "Made a task" and "Voted on a task" to "Started a chat" and
"Made a proposal". When you do one, WaveCenter writes a line in the
**ledger**, the permanent record of who did what and what it earned. The
points arrive at once, in the same step as your save.

Every action earns at least 1 point. Dane: "I want a floor of 1 point.
Every single action scores something." That includes chatting. Dane sees
"every form of human engagement as inherently valuable".

### How an action's value is worked out

An admin scores each kind of action on four **factors**, each with a plain
test for every level:

| Factor | Range | Asks |
|---|---|---|
| Effort | 0 to 3 | How much of your time and attention does it take? |
| Value | 0 to 3 | What does it do for the project and for other members? |
| Rarity | 0 to 2 | How often does a member genuinely do it? |
| Farm risk | 0 to 3 | How easily could it be repeated just to collect points? |

The formula is:

> **Points = 1 + Effort + 2 × Value + Rarity**

- The **1** is the floor, so no action is worth 0.
- **Value counts twice**, because value is the reason the game layer exists.
- **Farm risk is scored but not counted.** It is kept for the anti-farming
  work described below.

Two examples:

- **Voting on a task:** Effort 1, Value 2, Rarity 0, so 1 + 1 + 4 + 0 = **6**.
- **Finishing a task:** Effort 3, Value 3, Rarity 1, so 1 + 3 + 6 + 1 =
  **11**, near the top of the scale. These are the granular points for the
  act of finishing. The task's own worth comes separately, as globular
  points (see below).

You can see every action and what it's worth on the Game page, under
"How points are earned".

### What you earned stays earned

When an admin changes what an action is worth, the new value counts from the
next time someone does it. It never rewrites what you already earned. No one
can edit a line of the ledger, not even their own.

There is one exception, and it only applies while a DEO is young. While its
scoring is **provisional**, an admin can **rescore past points**: bring
points already earned up or down to what each action is worth today. This
lets early guesswork be corrected. A rescore never edits the ledger. It adds
correction lines, which can be negative, and it shows a preview before
anything is saved. Once an admin declares the points **final**, a one-way
switch, rescoring is no longer possible.

### You can vote on what actions are worth

On the Game page, you can say what you think each kind of action should be
worth. Your vote and the members' average are shown beside the admin's
value. **Today the votes are collected and shown, but they don't change what
an action earns yet.** How they will count is still Dane's decision. This is
the start of what the whitepaper calls a "continuously voted valuation
repository": over time, the members set the values, much as a market sets
prices.

## Globular points: what a task is worth

### Three voices, one score

Every task has a points value: what it is worth. That value is its **final
score**, and it is the average of three scores:

1. **The owner's score.** The member who owns the task gives it a number of
   points when they add it. A 0 means "not set yet".
2. **The AI score.** An AI reads the task and rates it (see the next
   section).
3. **The others' score.** The average of the points votes from every other
   member. The owner's own vote doesn't count here.

> **Final score = the average of the owner's, the AI's and the others'
> scores**, rounded to a whole number, with a half rounding up.

If a task is missing one of the three, that part is left out and the average
is taken of the rest, so a task is never stuck without a value. Until the AI
has rated a task, its score is **provisional**, and its page says "AI: Not
yet".

Examples:

- AI 12, owner 10, no votes yet: (12 + 10) ÷ 2 = **11**.
- AI 17, owner 20, three other members vote 15, 20 and 25 (an average of
  20): (17 + 20 + 20) ÷ 3 = **19**.

Each task's page has a panel, "How this task is scored", that shows all
three scores and the sum that produced the final one.

### How the AI rates a task

The AI rates each task on four factors, each from 1 to 5:

| Factor | Asks | A 1 looks like | A 5 looks like |
|---|---|---|---|
| **Scope** | How much is there to do? | One small change in one place: a colour, a word, a size | A whole system, or a parent task split into many sub-tasks |
| **Difficulty** | How hard is it to get right? | Anyone could do it from the description | Nobody knows yet how to do it; the design has to be worked out first |
| **Relevance** | How closely does it serve the mission? | A matter of taste | Foundation the rest is built on, such as the game layer or scoring itself |
| **Demand** | How much is it wanted? | Nice to have; nobody is waiting | Blocking: work is stopped, something is broken, or it's marked urgent |

Every level in between has its own one-line test, so anyone can check a
rating by hand and argue with it. The full tests are in the
[globular design](../GLOBULAR_SCORING_ALGORITHM.md), "The four factors".

WaveCenter, not the AI, turns the four ratings into points:

> **AI score = Scope × Difficulty × (Relevance + Demand) × 4**, rounded, and
> never less than 1.

- **Scope times Difficulty is the work.** They multiply because they
  compound: a big, hard task is worth far more than a big, easy one or a
  small, hard one.
- **Relevance plus Demand is how much that work matters right now.** It acts
  as a multiplier, from 8 for a taste matter nobody is waiting for up to 40
  for urgent foundation work.
- **The AI score runs from 8 to 1,000.**

A feel for the numbers:

| Task | Scope | Difficulty | Relevance | Demand | AI score |
|---|---|---|---|---|---|
| Change a word | 1 | 1 | 1 | 1 | **1** |
| Add Google sign-in | 3 | 3 | 3 | 4 | **13** |
| A typical new feature | 3 | 3 | 3 | 3 | **11** |
| A whole foundational system, urgently needed | 5 | 5 | 5 | 5 | **50** |

**Two AI models rate every task separately,** and their ratings are
averaged. The whitepaper asks for "multi-model consensus". If the two
models are 2 or more levels apart on any factor, the task's page says the
AI models disagree. The AI gives a one-sentence reason for each rating, and
every reason is kept and shown.

**What the AI reads:** the task's title, its details, its priority, its
parent task's title, its sub-tasks' titles and the names of its attached
files. **What it never sees:** the owner's points, anyone's vote, or anyone's
profile. That keeps the AI score an independent second opinion.

**When it rates:** WaveCenter checks every 30 minutes and rates any open
task that has no rating yet, or whose title, details or other inputs have
changed since its last rating. Finished tasks are not re-rated.

### What this means for you

- **Write a clear task description.** The AI can judge a task only from
  what's written on it. A one-line task for a big job will be rated low.
- **Split big work into sub-tasks.** The AI reads sub-task titles, and a
  parent task split into many sub-tasks is the top of the Scope scale.
- **Vote honestly on other members' tasks,** if your role allows it. Your
  vote is part of the others' score, a full third of each task's value.

### When a task is finished

When a task's status becomes **done**, its points are **locked** and count
toward its owner's globular total. Nothing moves them until the task is
reopened. Reopening and finishing a task again doesn't earn a second
"Finished a task".

One special case: Dane, as founder, chose not to set values on his own
tasks: "I'll leave it to AI to set the value of my tasks algorithmically."
On tasks Dane owns, the owner's score is left out, and the value is the AI
score averaged with other members' votes, unless he types a new owner's
score on an open task himself.

## How it adds up: your total

The **Leaderboard** (Game → Leaderboard) ranks every member by their
**Total**:

> **Total = Granular + Globular**

- **Granular** is your ledger total: all the points from your everyday
  actions.
- **Globular** is the sum of the points on the tasks you own that are done.
- The board also shows **Tasks**, how many tasks you have finished. That's a
  count, not points.

Members with the same Total share a rank. The board shows your name only if
your profile is Public, and hides your avatar if your profile is Private.
Your own **My Points** page (Game → My Points) shows your points, what you
did to earn them and your finished tasks.

When you earn points, small coloured discs, called **tokens**, float up to
your point total in the header. Bigger earnings show bigger discs. The number
in the header is your **Total**, the same as on the leaderboard: your
**Granular** points (from actions) plus your **Globular** points (from your
finished tasks).

Points are the game layer's measure of contribution. In the whitepaper's
words ("The Economy"), "no one is paid in USD or any other fiat currency":
members earn points and tokens instead.

## Keeping it fair

**Farming** means repeating an action just to collect points. WaveCenter
deals with it in four ways:

1. **Members are chosen for wanting to produce value.** Dane: "We will be
   aggressively screening out the kind of people who want to game the
   system."
2. **Everyday points are too small to chase.** "The point levels are so low
   that it is a waste of time to try to maximize them. The increase in point
   values associated with substance and quality will be huge."
3. **The easiest loops are already closed.** Finishing the same task again
   doesn't earn a second "Finished a task", and saving something with
   nothing changed records nothing.
4. **Penalties are planned.** "The system will look for signs of trying to
   game the system and actively penalize that type of behavior." This is not
   built yet.

Humans keep the final say over the AI. The whitepaper calls this "the
standing rule of human primacy over every automated decision". The AI is
one voice of three on every task, never the only one, except where an owner
chooses to leave the value to it.

## What isn't settled yet

These are planned or under discussion, but not built:

- **Members' votes on actions counting** toward what an action earns. Today
  they are shown only.
- **A way for a human to overrule an AI rating** directly, beyond its being
  one of three voices.
- **The guess game.** You guess what a task or action is worth before you
  see its score. How close you come gives you a **deviance score**, and your
  average over time becomes your **deviance quotient (DQ)**, a measure of
  how well you judge value.
- **Penalties for gaming the system.**
- **Reputation weighting,** so that a trusted member's voice counts for
  more.
- **In-person engagement,** which the whitepaper values highest of all. The
  top of the granular scale is being kept free for it.

The questions still waiting on Dane are listed in
[Open questions](open-questions.md).

## Words to know

- **Engagement:** one thing one member did. One line in the ledger.
- **Ledger:** the permanent record of every engagement and the points it
  earned.
- **Factor:** one of the things an action or a task is rated on.
- **Provisional:** not final yet. Provisional points can still be rescored,
  and a task's score is provisional until the AI has rated it.
- **Farming:** repeating an action just to collect points.

More words are in the [Glossary](glossary.md).

## Where this comes from

Each part of this guide summarises a longer page, which cites its own
sources:

- The idea, the two kinds of points and Dane's words on them:
  [Principles](principles.md), and the DEO whitepaper
  ([canon/deo-whitepaper.md](../canon/deo-whitepaper.md)).
- Everyday actions, the formula, rescoring and action votes:
  [Granular scoring](granular.md) and
  [GRANULAR_SCORING_ALGORITHM.md](../GRANULAR_SCORING_ALGORITHM.md).
- Task scores, the AI's factors and Dane's own tasks:
  [Globular scoring](globular.md) and
  [GLOBULAR_SCORING_ALGORITHM.md](../GLOBULAR_SCORING_ALGORITHM.md).
- The leaderboard's Total: `core/leaderboard.ts` and the database's
  `leaderboard()` function.
- Fairness: [Anti-farming](anti-farming.md).
- The guess game and what's planned:
  [SCORING_GAME_PLAN.md](../SCORING_GAME_PLAN.md).

When this guide and the code disagree, the code is what runs. Fix this page
in the same pull request.
