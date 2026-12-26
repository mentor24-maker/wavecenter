# Loop Engineering on WaveCenter

How WaveCenter is built: a **spec → build → review** loop, run from
WaveCenter's own scripts and skills, pointed at WaveCenter's own queue on the
tracker. Dane specs work
in plain language; agent sessions build it into pull requests and
independently review them; Dane merges. Nothing reaches `main` without a
passing CI check and his word.

The rules are WaveCenter's own. This file began as Spirality's setup wizard's
draft (Spirality commit `2aa0382`), and the loop's design came from Spirality,
but WaveCenter and Spirality are separate (Dane, WC-278, 2026-11-28).
WaveCenter shares only the tracker with Spirality, and reaches it through its
API. Spirality's contract,
[`docs/LOOP_CONTRACT.md`](https://github.com/mentor24-maker/spirality/blob/main/docs/LOOP_CONTRACT.md),
may be read for the history of why a rule exists, but it does not bind
WaveCenter. A change to how WaveCenter's loop works is made here, in
WaveCenter, with its own ticket.

## The three steps

| Step | Skill | Who runs it | What it does |
|---|---|---|---|
| 1 | `loop-spec` | a session, with Dane | interviews him, files small tasks with acceptance criteria and test steps |
| 1 | `loop-intake` | a loop | takes the oldest request he filed from the tracker page (`Requested`), writes it up in `loop-spec`'s shape with his words kept verbatim, slices it if it is more than one PR, and hands each ticket to him (`Needs your input`); his "go" queues it |
| 2 | `loop-build` | a loop | claims the next task, builds it in its own worktree, passes `npm run verify`, opens a PR, hands it to review |
| 3 | `loop-review` | a loop | independently re-verifies the PR, then hands it to Dane (`Ready to launch`) or back to build (`Rework`) |

The skills live in `.claude/skills/`; Claude Code discovers them nowhere else.

## Where WaveCenter's tickets are

WaveCenter's tickets are the **WaveCenter** project on **the tracker**, the ticket
system that runs on the Mac Mini (http://mac-mini.local:4180, ids like
`WC-12`). Every ticket touch goes through **`npm run wavecenter -- <command>`**,
WaveCenter's own door (`scripts/wavecenter_tasks.mjs` and `scripts/door/`):
written for WaveCenter, talking to the tracker only through its API, with no
code from Spirality (Dane on WC-269, 11/28). It reads the tracker's address
from `spirality.project.json` and runs inside Doppler (project `wavecenter`),
so the token is supplied without any agent or human handling it; on the Mini
each lane's runner names that lane's own sign-in (`TRACKER_TOKEN_NAME`).

It is the only door. The old copy of Spirality's ticket door that WaveCenter
ran before it (the `clickup` npm script) was removed in WC-289, and
`npm run check:door-names` (part of `npm run verify`) fails any skill,
`CLAUDE.md` or this file that names it again.

On the Mini the door reaches the tracker at `127.0.0.1`. Anywhere else, put
`TRACKER_API_URL=http://mac-mini.local:4180` in front of each command.

The everyday commands (`npm run wavecenter` bare prints the full list):

```bash
npm run wavecenter -- settings                                     # read-only; proves the sign-in works (prints the Settings page)
npm run wavecenter -- queue --claimable                            # first line = the task loop-build should claim
npm run wavecenter -- queue --status "In review"                   # first line = the task loop-review should take
npm run wavecenter -- get --task <id>                              # header + body, recorded PR, send-back count
npm run wavecenter -- comments --task <id>                         # the comments, oldest first, Mountain time
npm run wavecenter -- waiting [--task <id>]                        # is this ACTUALLY waiting on Dane? exit 0 no / 3 yes
npm run wavecenter -- task --name "..." --status Queued --priority high --tags epic --body-file -   # file a ticket
npm run wavecenter -- claim --task <id>                            # loop-build's atomic claim
npm run wavecenter -- status --task <id> --status "In review"      # a machine-status move; assignees auto-cleared
npm run wavecenter -- ask --task <id> --status "Needs your input" --body-file -   # hand it to Dane: card + status + assignment
npm run wavecenter -- pr-opened --task <id> --pr <pr-url>          # record the PR (required; verifies both directions)
npm run wavecenter -- verdict --task <id> --pass|--fail --if-status "In review" [--commit <40-hex>] --body-file -   # the review verdict; a PASS on a ticket with a PR must carry --commit (the PR head)
npm run wavecenter -- describe --task <id> --body-file -           # REPLACE the description (left column)
npm run wavecenter -- comment --task <id> --body-file -            # a plain note
npm run wavecenter -- tag --task <id> --add wont-do                # kill or park (see below)
npm run wavecenter -- relay [--dry-run]                         # the merge lane: act on Dane's merge phrase and his answers
npm run doctor                                                  # every expected key in Doppler; tracker and repo agree
```

Every write reads itself back, and a step that fails says so. The script
refuses a `> ` blockquote before sending.

**Who it signs in as.** Each loop lane has its own sign-in (`loop-build`,
`loop-review`, `loop-intake`, `relay`, each a `TRACKER_TOKEN_*` key in
Doppler). A session started by hand signs in as `hand-run`, never as Dane.

## The eight statuses — and the two that are yours

| Status | What it means | Whose move |
|---|---|---|
| `Requested` | you asked for it from the tracker page; nobody has specced it yet | machine (spec pass) |
| `Rework` | review sent it back — a branch and a PR already exist | machine |
| `Queued` | waiting for a build loop to pick it up | machine |
| `Building` | a loop is writing the code | machine |
| `In review` | a loop is checking that code against the task | machine |
| **`Needs your input`** | stuck — a question or decision only you can settle | **yours** |
| **`Ready to launch`** | built and independently verified, waiting for your go | **yours** |
| `Live` | merged and shipped — closed, out of your open view | — |

The two human statuses ask different things. `Needs your input` wants an
**answer**: a loop stopped and wrote you a plain-language question. `Ready to
launch` wants a **yes**: nothing is wrong, it is finished and waiting on the
merge only you authorize. On a normal day you can ignore the other six.

**`Requested` exists** so you can file work from the tracker page
("New request" in its header, or http://mac-mini.local:4180/new) without
opening Claude Code, and so the build loop never builds from your unspecced
words: no loop claims a `Requested` ticket, and a spec pass turns it into
`Queued` tickets for you to approve.

**`Rework` exists** so a half-built ticket is never mistaken for one nobody
has started. loop-build drains every `Rework` ticket before any `Queued` one,
oldest first, priority ignored: priority says what to *start*; rework is not
started, it is finished.

Two rules keep it honest:

- **No loop ever puts a ticket into `Live`.** Only a merge does, and only you
  authorize a merge.
- **No loop ever takes a ticket out of `Needs your input` or `Ready to
  launch`.** Once handed to you it stays yours until you act. Your merge
  phrase on a `Ready to launch` ticket is you acting: the relay reads it,
  re-checks every gate, merges and moves the ticket. Your reply to the
  question card on a `Needs your input` ticket is you acting too: the same
  relay moves the ticket to `Queued`, `Rework` or `Live` by the contract's
  table, and notes on your reply that it did.

### Assignment is the handoff

Your "what needs me" is the tracker's **Waiting on you** page. Loops assign
you when a ticket enters one of your two statuses and clear assignees when it
returns to a machine status; the `status` command enforces both and verifies
they stuck. A ticket in a machine status with you still assigned is a bug.

### The operator card

Anything a loop puts in front of you arrives as one comment in a fixed shape,
posted by `ask` together with the status move so the two can never come apart:
your own words that caused the ticket (in a fence, verbatim), what's going on
in 50-100 plain words, and the ask under a red **NEEDED FROM DANE:** banner,
last on the card. An ask that spends money or cannot be undone must carry the
command that proves it, its real output, and when it was run.

A card that asks for a reply must name answers the ticket page can draw as
one-click buttons (WC-376): quote them (`Your move: Reply "set to 97" or "keep
95"`), give letters over a lettered list (`Your move: Reply A or B`), or say
`Your move: Reply in VS Code — <why>`. One question per card, never "reply
here" (the page has no reply box), and first ask whether the lane can check
the thing itself instead of asking you. `ask` turns away a card that breaks
this, and a Reply card cannot go into `Ready to launch`.

Detail goes in the **description** (left, wide); the card is the only thing in
the **comments** (right, narrow).

### Killing and parking a ticket

There is no `Won't do` status. A ticket you decide against closes as `Live`
plus the **`wont-do`** tag and a comment saying nothing shipped. A ticket that
is real but not worth a queue slot right now closes as `Live` plus the
**`deferred`** tag, keeping its description and comments; reviving it is
setting the status back to `Queued`.

### Work left after the merge gets its own ticket

Some pull requests leave a step that can only happen **after** they merge:
pasting a template into a dashboard, changing a setting in a live service,
adding a key, pointing a web address. A ticket goes `Live` when its PR
merges, and `Live` takes it out of the open view, so a step written only in
a doc, a merge card or a closed ticket is forgotten. The rule is WaveCenter's own: work that is left after the merge gets its own
ticket. (It was first learned in Spirality from SP-164 on 2026-11-10; its
contract, [`docs/LOOP_CONTRACT.md`](https://github.com/mentor24-maker/spirality/blob/main/docs/LOOP_CONTRACT.md),
under "Merge phrases", has that history.)

**Why here (2026-11-28):** WC-257 went `Live` on 2026-11-27. Its live step
(pasting the new email templates into the live service) was written only in
one sentence of its merge card, in its Non-goals and in
`docs/EMAIL_SETUP.md`. Nothing on the live site changed, and nobody noticed
until Dane got an old-style email.

What each step of the loop does:

1. **First, try to automate it.** A manual step is a finding (WaveCenter's
   rule, as in Spirality's doctrine it began from). If this pull request can do the step itself, by a script,
   a migration or the pre-merge step, it does, and there is no follow-up.
2. **Otherwise, file it as its own ticket, before the hand-over.** One
   ticket per step, named for the step, filed the WaveCenter way
   (`npm run wavecenter -- chat-task`, `npm run wavecenter -- task`,
   `npm run wavecenter -- chat-record`), whose description says what to do,
   where, and how to tell it worked, and carries the line
   `Waits on: WC-<the ticket whose PR it follows>`.
   - `loop-spec` and `loop-intake` file it **at spec time** when the spec
     puts a live step outside the build (in its Non-goals, as WC-257's
     did).
   - `loop-build` files it before opening the PR for any step still left
     (reusing one the spec already filed, named in its Non-goals as
     `after the merge: WC-<n>`), and writes `After the merge: WC-<n> — <name>` (or
     `After the merge: none`) in the PR body and on its own ticket.
   - `loop-review` sends a PR back to `Rework` when it mentions an
     after-merge step (in its body, its spec's Non-goals or a doc it
     changes) with no follow-up ticket, naming the step. A `Ready to launch`
     card names the follow-up ticket instead of describing the step.

**Where a follow-up waits: `Queued` with a `Waits on:` line.** No new
status. The contract's table gives `Queued` as "waiting for a build loop to
pick it up", and its "A ticket that waits on another" section says: "While
any ticket it names is still open, wherever that ticket lives (this list or
another), `queue --claimable` leaves it out ... and `claim` refuses it".
So the ticket is open and on the board from the moment it is filed, and no
build pass can take it until the PR it follows has merged (its ticket goes
`Live`). Then the build lane claims it like any other: it does what an agent
can do (a command, a CLI call) and hands Dane only what is genuinely his (a
secret value, a billing screen, a browser login or a decision), with `ask`.
If the ticket it waited on closed without its PR merging (`wont-do`), the
build pass does not do the step: it asks Dane whether to close it.
`Requested` was the other route, and it is wrong for this: it feeds
`loop-intake`, which would hand Dane a step that is already specced. A
follow-up `loop-intake` files is the exception: like every slice that lane
files, it starts in `Requested` and his "go" moves it to `Queued`, where its
`Waits on:` line holds it the same way.

### Titles

A ticket's name says in plain words **what breaks and who feels it**, or what
you will be able to do once it ships. The diagnostic sentence goes in the
description.

### Type, Started By and How It Ended

Every ticket carries three labels, so a report can tell a new feature from a
fix-up without guessing from its name. They mean the same as the tracker's
(first set out in Spirality's `docs/LOOP_CONTRACT.md`), and WaveCenter reads and sets them
through its own door: `npm run wavecenter -- ticket-type --ticket WC-<n>` and
`npm run wavecenter -- set-type --ticket WC-<n> [--type <v>] [--started-by
<v>] [--ended <v>]` (WC-274). The door reads each write back and exits
non-zero when it did not stick.

**Type**, one of four:

| Type | What it means |
|---|---|
| `feature` | Something new or changed that WaveCenter does: a screen, a rule, a lane, a door command. A ticket that changes how a screen explains itself is still a feature. |
| `fix` | Something that should already work and does not. |
| `operational` | Work that adds nothing new and exists only to keep things running. The test: if everything had run perfectly, would this ticket exist? A merge-conflict fix-up, a step left after a merge (a dashboard paste, a key, a live setting), re-running a failed step, unsticking a ticket. |
| `documentation` | The ticket's only output is written rules or explanations. The work-log entry every pull request carries does not make a ticket one. |

**Started By**: `operator` (Dane: his chat, his request on the tracker page,
his own task handed off), `client` (any other WaveCenter member's task), or
`agent` (a session found the work on its own; an agent session is never a
person).

**How It Ended**, closed tickets only: `done`, `wont-do`, `duplicate` or
`test`.

**Who sets them (WC-275).** Each skill sets Type and Started By right after
it files a ticket, and treats a refused `set-type` as a failed filing:

- `loop-spec`: Type judged from the spec; `operator` when it is Dane's own
  words, `agent` when the session found it.
- `loop-intake`: Type judged from the spec, named on his card so his "go"
  keeps it or his reply changes it; always `operator`.
- `loop-build`: a follow-up it files is `agent`; a step left after the merge
  is `operational`. When Dane's reply on a ticket names a Type ("make it a
  fix"), `loop-build` sets it before building.
- `loop-handoff`: Type judged from the task; Started By is `handoff-next`'s
  `startedBy`, `operator` for Dane's task and `client` for any other
  member's.

How It Ended is not set by any skill yet (the next ticket in WC-269).

**Older tickets (WC-277).** Tickets filed before these rules got their three
labels in one fill, from the table `docs/ticket-class/wavecenter.tsv` (one row
per ticket, with a short reason). `npm run wavecenter -- type-backfill` prints
what the table would change and writes nothing; with `--apply` it writes each
ticket that differs and reads it back. A value already on a ticket is kept
unless the row's `replace` cell names that field. To correct a ticket later,
change its row and rerun, or use `set-type`.

## The two traces a ticket must carry

- **`PR opened: <url>`** — written by `pr-opened`, which first checks that the
  PR body links back to the ticket, then reads its own comment back with the
  same parser the review step uses.
- **`REVIEW: PASSED — …`** or **`REVIEW: sent back to Rework — …`** — written
  by `verdict`. `Ready to launch` is refused unless the newest verdict is a
  PASS, from both doors (`ask` and `status --no-card`).

A send-back counts its round. **The fourth is refused**: three send-backs
mean the spec was wrong, not the build, and the ticket goes to you with the
three reasons listed and named options (respec / split / drop).

## How to run it

**On the Mini, on a timer.** Four launchd jobs, named from `launchdPrefix` in
`spirality.project.json`, run from the main checkout at `/Users/daneofearth/WebApps/wavecenter`:

| Job | What it runs | How often |
|---|---|---|
| `com.wavecenter.loop-build` | a Claude pass of `loop-build` | every 30 minutes |
| `com.wavecenter.loop-review` | a Claude pass of `loop-review` | every 30 minutes |
| `com.wavecenter.loop-intake` | a Claude pass of `loop-intake` | every 30 minutes |
| `com.wavecenter.relay` | `npm run wavecenter -- relay`, no Claude | every 10 minutes |

Each lane pulls a clean `main` before every pass and signs in to the tracker
as itself (`loop-build`, `loop-review`, `loop-intake`, `relay`). The scripts
are in `scripts/` (`install_loop_runner.sh`, `loop_runner.sh`, `run_relay.sh`
and their helpers). They are WaveCenter's own and are changed here.

**Which relay runs WaveCenter's merges (WC-294).** WaveCenter's own merge
lane, `npm run wavecenter -- relay` (`scripts/door/relay.mjs`, written for
WaveCenter and talking to the tracker only through its API). The relay job
runs it through `scripts/run_relay.sh`. The old copy's relay it replaced was
removed with the rest of that copy in WC-289, so there is no switching back:
a misbehaving relay is fixed in `scripts/door/relay.mjs`.

**Where the lanes' Claude sign-in comes from (WC-181).** Every pass signs in
to Claude with `CLAUDE_CODE_OAUTH_TOKEN` from Doppler `wavecenter/dev` (the
project and config in `spirality.project.json`) when one is stored. At the time of
writing, `wavecenter/dev` holds that secret as a Doppler reference to
Spirality's, `${spirality.dev.CLAUDE_CODE_OAUTH_TOKEN}`, so there is one token
to rotate. Dane chose WaveCenter's own token (WC-359, answer B, 2026-12-18);
until a hand-run session stores the one he makes with `claude setup-token` as
`CLAUDE_CODE_OAUTH_TOKEN` in `wavecenter/dev`, that secret is still the
reference to Spirality's, and this paragraph changes once the token is stored.
The token is made by Dane on the Mini (`claude setup-token`, a browser login; it lasts
about a year) and stored in Doppler. With no token
stored, a pass runs on the Mini's own browser sign-in, as before. Either way
the line after each `START` in the lane's log says which one it used, and the
token's value never appears in a log or on a command line: only the `claude`
process gets it, in its environment (`scripts/lib/claude_token.sh`).

**The usage check (WC-371).** Every project spends the same Claude accounts, so
the Settings page's **Stop at Usage (%)** cutoff (`usage.stop-at`, 50 to 100,
95 until changed) protects them only when every project's lanes respect it.
WaveCenter's two runners (`scripts/loop_runner.sh` and
`scripts/project_lane_runner.sh`) do, with WaveCenter's own code
(`scripts/lib/usageCheck.mjs` and `scripts/lib/usage_check.sh`; nothing is
imported from Spirality). While `spirality.project.json` says
`"usageLimitSleep": true`, each runner, just before it would start Claude and
after it has read the pass's sign-in, makes one tiny Claude run (Haiku, no
tools, in an empty temporary folder) with that same sign-in and reads the
five-hour and weekly usage from it. Under the cutoff, the pass starts. At or
over it (exactly at counts), Claude does not start: the log gets a dated
`SKIP` line (never `START` or `END`, so nothing counts it as a pass) and the
lane sleeps until the window that is over resets, in Mountain time. The main
runner's sleep ends early on a wake file, and the check runs again; the
hand-off runner has no wake file, so it sleeps in turns of at most its normal
interval and then pulls main and checks again, which lets a changed cutoff
count within one interval. Any doubt, such as a Claude run that failed or
timed out, a settings read that failed, an unreadable answer, a reset time
already past or one further off than the window is long, starts the pass as before: the check never stops a pass on a guess. Every pass
that gets this far logs one line, `[loop-runner] <time> usage check: ...`,
which is how to see it working:
`ssh mac-mini.local 'grep -h "usage check:" ~/loop-logs/wavecenter-loop-*.log | tail -3'`.
A cutoff of 100 turns the check off with no Claude run; removing the
`usageLimitSleep` line turns it off for good, and the runners then behave as
they did before. Run it by hand with `node scripts/lib/usageCheck.mjs` (one
line: `under|over|unknown <seconds> <sentence>`). A lane keeps the
runner it started with, so the lanes are restarted once after this merges
(WC-373).

**Moving to the other Claude account (WC-374).** With the usage check on, a
lane does not sleep while another stored account is under the cutoff. The
accounts are the secrets named `CLAUDE_CODE_OAUTH_TOKEN_<ACCOUNT>` in
`wavecenter/dev` (each one account's token; in practice Doppler references to
Spirality's, so there is one token per account to rotate). The order: the
account `CLAUDE_ACCOUNT` names first, then the others by name. `CLAUDE_ACCOUNT`
is Spirality's shared switch (set from the tracker's Settings page there);
WaveCenter only reads it, so both projects lean on the same account first.
Before each pass the runner takes the first account not marked out and runs
the usage check on it. Over the cutoff, the account is marked out until its
reset and the next is checked. With every account out, the log gets one line,
`every Claude account is at or over the 95% cutoff; sleeping until <time> MT`,
a `SKIP` line, and the lane sleeps until the earliest reset. A pass that
Claude's own usage limit closes marks its account out too (until the reset in
Claude's message, or an hour when it names none).

The accounts out are kept in one shared file, `<slug>-claude-accounts-out` in
the log folder (`~/loop-logs/wavecenter-claude-accounts-out`): one
`<ACCOUNT> <reset epoch>` line each, names and times only, never a token,
always written whole (temp file, then rename). Every lane reads it, so none
re-checks an account already known to be out; an entry whose reset has passed
is ignored, so that account is tried in its place in the order again. When
every account is in the record, the lane does not sleep on the record alone:
it runs the usage check once on the account that resets earliest, so turning
the check off or raising the cutoff in Settings wakes the lanes on the next
pass (a check that is no longer over drops that entry and uses the account).
A limit message whose named reset time passed under an hour ago means the
limit is already lifted, and marks nothing. Two
lanes writing at the same moment can lose one entry; the next pass's own
check puts it back. An account whose token cannot be read is skipped without
being marked out. With no `CLAUDE_CODE_OAUTH_TOKEN_<ACCOUNT>` stored, or none
usable, the runner behaves as before (`CLAUDE_CODE_OAUTH_TOKEN`, then the
machine's own sign-in). The line under `START` names the account, never the
token: `this pass signs in to Claude with CLAUDE_CODE_OAUTH_TOKEN_<ACCOUNT>
(account <account>) from Doppler wavecenter/dev`. See it with
`ssh mac-mini.local 'grep -h "signs in to Claude with\|every Claude account" ~/loop-logs/wavecenter-loop-*.log | tail -3'`.
The code is `scripts/lib/claudeAccounts.mjs` (order, record) and
`scripts/lib/claude_accounts.sh` (the runner's step), WaveCenter's own.

**A model's own limit (WC-377).** "You've hit your Fable limit" is not the
account's limit: the account's other models still work. Claude's limit lines
are told apart by the word before "limit". A model family from the Settings
list (opus, sonnet, haiku, fable, any letter case) is that model's limit; weekly,
session, `5-hour`, plain "your limit", "usage limit reached" and any other word
are whole-account limits, as before. A model limit is its own line in the
accounts record, `<ACCOUNT> <model> <reset epoch>` (for example
`FERN fable 1798...`); the old `<ACCOUNT> <epoch>` lines keep their meaning.
Before choosing an account, a pass works out its model family: the model set
for the lane in Settings, or for a lane on Claude's default (`/loop-handoff`
always) the `model` in the project's `.claude/settings.local.json`,
`.claude/settings.json`, then `~/.claude/settings.json`, matched by family so an
id not on the Settings list still counts. If none is readable the pass is
`unknown`: a model limit that closes it holds back the named model and
`unknown` on that account. A pass skips an account out as a whole or out for
its model. With none left, the log gets one `SKIP` line naming the model and
the time it is back (`no Claude account is free for Fable (...); sleeping until
<time> MT`); the lane sleeps in turns of at most its wake time and looks again,
so changing its model in Settings takes effect at the next turn. The lane never
switches model on its own: the model is Dane's setting. The usage check (five-hour
and weekly numbers only) never clears a model entry; it clears whole-account
entries as before. Every pass logs `model for this pass: <family> (set in
Settings)` or `(Claude's default)`. All four looping lanes have run this code
since they were restarted on 2026-12-25 (WC-378).

**Where the lanes run from (WC-359).** The rule: every WaveCenter lane's
launch file (`~/Library/LaunchAgents/com.wavecenter.<lane>.plist`) names a
script in `/Users/daneofearth/WebApps/wavecenter/scripts/`, never one in
Spirality's folder. The check is
`plutil -extract ProgramArguments json -o - ~/Library/LaunchAgents/com.wavecenter.<lane>.plist`.
loop-build, loop-intake, loop-review and relay run WaveCenter's own runners,
reinstalled from WaveCenter's folder on 2026-12-18. (On 2026-12-11, SP-575,
Spirality's installer had moved them onto Spirality's runner without WaveCenter
being asked.) Spirality's installer now refuses outright to install,
uninstall or rename them, with or without `--take-over`, because
`spirality.project.json` here carries `"ownLanes": "WC-278"` (WC-369,
Spirality's PR #556). The same line makes Spirality's `release name` refuse
WaveCenter and its `scripts/scope_project_lanes.sh` leave WaveCenter out. To
reinstall, run
`bash ~/WebApps/wavecenter/scripts/install_loop_runner.sh --install` from
`main`, never from inside a lane (it reloads the build lane), in the steps
under "Restarting the lanes after a runner change" below, then check one pass
per lane (its START and END lines and the Doppler line). Their scoped
Doppler sign-in is the service token in `~/.config/wavecenter/lanes.doppler-token`
(mode 600, copied there on the Mini by the WC-359 build pass; it reads
`wavecenter/dev` only). A lane running WaveCenter's runner says in its log that
it used that token.

**Restarting the lanes after a runner change (WC-373, WC-378).** A looping lane
(build, review, intake, handoff) is a bash loop that keeps the code it started
with. The pull before each pass updates the files on disk, not the loop already
running, so a merged change to `scripts/loop_runner.sh`,
`scripts/project_lane_runner.sh` or a shell file they source from
`scripts/lib/` does nothing until the lanes are restarted. A hand-run session
does it, on the Mini or over `ssh mac-mini.local`:

1. **Check that nothing is mid-pass.** Run
   `~/WebApps/wavecenter/scripts/install_loop_runner.sh --status`. Under each
   looping lane (build, review, intake, handoff) the `lock:` line says either
   "asleep between passes, next pass due <time>" (safe to restart) or "a pass
   is working" (wait). "Cannot tell" means look by hand: a runner is idle when
   its only child process is `sleep`
   (`ps -axo ppid,command | awk '$1 == <runner pid>'`; the pid is in
   `launchctl list | grep com.wavecenter`). The installer also reloads the
   relay, ai-rating and evolution jobs, so those must be idle as well:
   `launchctl list` shows `-` for their pid. Leave at least a minute before
   the due time.
2. **Put the merged change on disk first.** The installer never pulls `main`;
   only a lane's or the relay's own pass does, and a runner loads its
   `scripts/lib/` files before its first pull. Restarted on a checkout that is
   behind, a lane holds the old code and looks fine: `--status` still shows
   every job loaded, new pids and "a clean main". So, in the main checkout:
   `git -C ~/WebApps/wavecenter pull --ff-only origin main`, then
   `git -C ~/WebApps/wavecenter log --oneline -5` and confirm the runner
   change's merge commit is listed. A pull that is refused (the lane logs show
   "pull of main refused" lines) means stop and find out why before restarting.
3. **Run the installer**, then `--status`: every job is loaded, and the four
   looping lanes have new pids.
4. **Read the logs.** A job that is not paused starts a pass as soon as it is
   loaded (a lane paused in Settings does not; the relay does only when its
   wake time is up), so each running looping lane's log shows the new code at
   work within about a minute.

```bash
/Users/daneofearth/WebApps/wavecenter/scripts/install_loop_runner.sh --status     # loaded? running? last pass?
/Users/daneofearth/WebApps/wavecenter/scripts/install_loop_runner.sh              # install, or reinstall after a change
/Users/daneofearth/WebApps/wavecenter/scripts/install_loop_runner.sh --uninstall  # remove every WaveCenter job
```

The question is never "shall I start one", it is "what is it doing": each
lane writes its log to `~/loop-logs/wavecenter-<lane>.log` on the Mini, and
nobody starts a loop by hand while they are loaded. Install from an agent
session, never from inside one of the lanes: the installer reloads the job it
would be running in.

Your day:

1. **Morning:** run `loop-spec` in a session, answer its questions, approve
   the task list.
2. **During the day:** the loops build and review. Each `Ready to launch`
   ticket lands in *Waiting on you* with a link or a command and test steps.
3. **When you're ready:** comment **`merge`** (or `merge it`, `ship it`, `approve`) on the ticket, the whole comment and nothing else. The relay
   merges it, only with the `verify` check green, then sets the ticket
   `Live`. "merge PR #N" is not a phrase and does nothing.
4. **When a ticket asks you a question** (`Needs your input`): answer as a
   comment on the ticket; the relay moves it on.

### What the `verify` gate is

`npm run verify` is the definition of done. It is WaveCenter's own `verify` script (`npm run check:syntax && npm run check:door-names && npm run check:secrets && npm run check:core-boundary && npm test && npm run typecheck && npm run build && npm run check:browser-secrets`). WaveCenter's own door, merge lane and health check are tested by `npm test` (`scripts/door/*.test.mjs`); the old copy's own tests (`test:loop`) went with WC-295. CI's `verify` check runs `npm run verify` on
every pull request, and `main` cannot merge without it green. The build loop
runs it before opening a PR; the review loop runs it again.

A new kind of check is added to `npm run verify`, and every lane inherits
it at once.

### Safety — why this is wired the way it is

- `main` is what ships. A hook refuses edits on `main`
  (`scripts/hooks/block_edits_on_main.cjs`, wired in `.claude/settings.json`);
  every change is a branch, a PR and a green check, and GitHub's branch
  protection refuses anything else.
- No loop merges on its own judgement. Ever. `Ready to launch` is a request,
  not an action; only your exact merge phrase releases it, and the relay that
  carries it out is your hands, not a decision-maker.
- Every write to the tracker is verified by reading it back.
- Urgent priority is yours alone; the script refuses to set it without a
  written claim that you asked.
- This repository is public. The review loop greps every diff for anything
  that looks like a key.

## The work log

`docs/work-log/` is a plain-English record, one file per merged PR, named
`<YYYY-MM-DD>-<branch>.md` and written inside the PR it describes. One file
per entry means two PRs built at the same time never conflict on the log.
`ls -r docs/work-log` lists it newest first. The log is for you, not for the
machine.

## Cost

A loop is an agent running continuously, so it spends tokens whether the
output is good or not. Start with one build loop on small, self-checking
work, confirm the value, then widen.
