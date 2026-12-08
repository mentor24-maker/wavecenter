# Granular scoring

[← Scoring wiki](README.md)

Granular scores are the small automatic points for tiny, mechanical actions
(see [Principles](principles.md)). The full factor tables and every
action's scores are in
[GRANULAR_SCORING_ALGORITHM.md](../GRANULAR_SCORING_ALGORITHM.md); this
page is the short version.

## One value per kind of action

Each kind of action is one row of the `game_scoring_rules` table: a name,
what exactly counts, and its points. Every time a member does one, the
database writes a row in the ledger (`engagements`) in the same step as the
save, copying the points from the rule at that moment. Changing a rule
later never rewrites what someone already earned (`docs/DATA_MODEL.md`,
"The game layer"). The one way past points move is a rescore, which adds
correction rows instead ([Rescoring past points](#rescoring-past-points)).

45 actions are listed on a fresh database, and all 45 earn points today.
The first 40 came from the app itself and two sweeps of it;
the second sweep of the app on 2026-11-22 (WC-188,
`supabase/migrations/20261122140000_scoring_actions_sweep_2.sql`) found
fifteen more, and each shows "Not active yet" on Game → Manage until it is
wired up by its own "earns its point" ticket. "Started a chat" (WC-189),
"Added a project" (WC-190), "Added a project tag" (WC-191),
"Made a proposal" (WC-192), "Changed a proposal" (WC-193), "Deleted a
proposal" (WC-194), "Changed a Home box" (WC-195), "Starred a
message" (WC-196), "Scored an action's factors" (WC-197), "Gave a
reason for a factor" (WC-198), "Added a token size" (WC-199),
"Changed a token size" (WC-200), "Deleted a token size" (WC-201),
"Rescored past points" (WC-202) and "Made points final" (WC-203) are
wired; none is left to come
(`docs/GRANULAR_SCORING_ALGORITHM.md`, "The table").

### The website manager's actions

The website manager (Admin → Website, `docs/WEBSITE_MANAGER.md`) added two
more on 2026-11-24 (WC-213,
`supabase/migrations/20261124150000_score_made_a_page.sql`), each worth 1
point to start, with its four factors left blank for an admin to score on
Game → Manage:

| Action | Counts when | Credited to |
|---|---|---|
| Made a page (`made_a_page`) | A new page of the website is saved. | The member who made it. |
| Published a page (`published_a_page`) | A draft page is made public. | The member who published it. |

A refused save, a rename, saving a page that is already published, and a
write made with the service key (nobody signed in) earn nothing. Taking a
page back to a draft and publishing it again is a second publish; only a
role with the Manage website permission (admins, to start) can do either.
Changing a page's sections is not scored yet.

### The Projects discussion board's actions

A project's discussion board (WC-317) added two more on 2026-12-01
(WC-318, `supabase/migrations/20261201190000_score_forum_threads_and_replies.sql`;
Dane: "Game layer is fundamental."), each worth 1 point to start. Their
four factors and a reason for each are stored on their rows, so the Admin
page's batch proposes the formula's value
([GRANULAR_SCORING_ALGORITHM.md](../GRANULAR_SCORING_ALGORITHM.md), "A
project's discussion board"):

| Action | Counts when | Credited to | E | V | R | F | Formula |
|---|---|---|---|---|---|---|---|
| Started a project thread (`started_a_project_thread`) | A new thread is saved with its opening message. | The member who started it. | 1 | 2 | 1 | 3 | 7 |
| Replied in a project thread (`replied_in_a_project_thread`) | A reply is saved in a thread. | The member who wrote it. | 1 | 2 | 0 | 3 | 6 |

A team's discussion board (WC-327) earns these same two actions: starting a team thread is "Started a project thread" and replying in one is "Replied in a project thread". The names say "project"; the points are for the same act.

Why each factor got its score:

- **Started a project thread.** Effort 1: a title and an opening message, a
  short form, under a minute. Value 2: it opens a discussion the other
  members read and reply to. Rarity 1: new threads are started a few times
  a week. Farm risk 3: its starter can delete it while nobody else has
  replied, so start-and-delete loops.
- **Replied in a project thread.** Effort 1: a few words, under a minute.
  Value 2: the other members read it in the thread. Rarity 0: members can
  reply many times a day. Farm risk 3: its writer can delete it, so
  reply-and-delete loops.

The opening message is part of starting the thread, so a new thread earns
one point, not two. A refused save and a write made with the service key
(nobody signed in) earn nothing; editing or deleting a post or a thread is
not scored yet.

### Private contact settings

"Changed a contact setting" (`changed_a_contact_setting`, WC-342) counts
when a member switches one of their private settings for a contact; saving
it unchanged or a service-key write earns nothing. 1 point (E 0, V 0, R 0,
F 3). The engagement does not name the contact.

## Rescoring past points

While a DEO's scoring is still **provisional** (`game_settings`), an admin
can bring points already earned up or down to what each action is worth
today: Admin → "Rescore past points". It shows a preview first and saves
nothing until the admin clicks "Rescore these". The ledger is still never
rewritten: a rescore **adds** correction rows (`tool` = `rescore`, with a
`rescore_id`), one per member per action whose credit changes, and a
correction can be negative. To work out what is owed, the rescore counts
only real actions, never earlier corrections, so running it twice changes
nothing the second time. Once points are declared final, the database
refuses any rescore (`apply_rescore` in
`supabase/migrations/20261103160000_rescore_past_points.sql`;
`docs/DATA_MODEL.md`, "Rescoring past points while scoring is
provisional"). Dane asked for this on 2026-11-03, so that a new DEO's
early guesswork values can be corrected later.

## The four factors

Each kind of action gets a whole-number score on four factors, each with a
plain test per level (`docs/GRANULAR_SCORING_ALGORITHM.md`, "The four
factors"):

| Factor | Range | Asks |
|---|---|---|
| Effort (E) | 0 to 3 | How much of the member's time and attention the action takes. |
| Value (V) | 0 to 3 | What it does for the project and for other members. |
| Rarity (R) | 0 to 2 | How often a member genuinely does it. |
| Farm risk (F) | 0 to 3 | How easily it can be repeated just to collect points. |

## The formula

> **Points = 1 + E + 2 × V + R**

This is `granularPoints` in `core/game.ts`.

- **The 1** is the starting point every recorded action gets, so none
  scores 0.
- **Value counts twice**, because value is the reason the game layer exists.
- **The range is 1 to 12.** Finishing a task proposes 11; switching the AI
  agents on or off proposes 1.

A worked example, voting on a task: E = 1, V = 2, R = 0, so
1 + 1 + 4 + 0 = **6** (`docs/GRANULAR_SCORING_ALGORITHM.md`, "The formula").

## Why farm risk is scored but not counted

The first version took F away from the total, and six actions came out at
0. 19 of the 24 actions have F = 3, so it worked as a flat −3 that barely
told actions apart. Dane, 2026-11-02: "I agree to all three. Drop F at this
level." F is still scored and stored, kept for the
[anti-farming](anti-farming.md) work to come
(`docs/GRANULAR_SCORING_ALGORITHM.md`, "Why farm risk is not in the
formula"; pull request #131).

## How a value goes live

1. The four factors are stored on each rule (`effort`, `value`, `rarity`,
   `farm_risk`, all four or none; none means "not scored yet").
2. On the Admin page (`/admin`), an admin clicks **Recalculate action
   points**. WaveCenter shows each action's points now and by the formula.
   Nothing is saved yet.
3. **Put these live** saves only the rows that change, through the same
   admin-only path as Game → Manage.
4. The new value counts from the next time the action happens.

(`docs/GRANULAR_SCORING_ALGORITHM.md`, "How a value goes live once Dane
approves"; `docs/DATA_MODEL.md`, "Who may change the scoring rules".)

## How an admin scores a new action

On Game → Manage (`/game/manage`), only a role with manage game scoring
(`game.edit`, admin only to start) may add an action or change one. Adding
one asks for its four factors from dropdowns that read the plain tests
(`docs/DATA_MODEL.md`, "Who may change the scoring rules"). The steps
(`docs/GRANULAR_SCORING_ALGORITHM.md`, "Scoring an action added later"):

1. Read what exactly counts.
2. Score E, V, R and F with the four tables. For F, ask: does anything undo
   it, and can it be saved again unchanged? If so, F is 3.
3. Points = 1 + E + 2 × V + R.
4. Add a row with one line of reasons to the table in
   `docs/GRANULAR_SCORING_ALGORITHM.md`, in the same pull request that wires
   the action.
5. Write the same reasons on Game → Manage: "why" beside each factor (or
   in the add-action row), so the Admin page's pop-ups show them.

A new action is not active until an agent wires it to a function, a
database trigger and a test (`docs/DATA_MODEL.md`, "Who may change the
scoring rules").
