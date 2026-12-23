---
name: loop-review
description: Pick the next "In review" task from the WaveCenter queue in the tracker, independently verify its pull request (`npm run verify` + code review + a real test pass), then either mark it "Ready to launch" and ping Dane to merge, or send it back to "Rework" with notes. Designed to be run on a timer with `/loop 30m loop-review`. Never merges on its own.
---

# Loop: Review

Step 3 of 3 in WaveCenter's development loop (spec → build → review), the loop Spirality defines.
See `docs/LOOP_ENGINEERING.md` for the whole system.

Each run verifies **one** task's PR, so Dane only ever sees PRs that already
passed an independent check.

## Before anything: one reviewer

Two review passes verifying the same ticket overwrite each other's verdict.
On the Mini the review lane (`com.wavecenter.loop-review`) runs this skill
every 30 minutes, so: **do not start this loop by hand while that lane is
loaded**.

**First tell which one you are.** The lane's runner, `scripts/loop_runner.sh`,
exports `LOOP_RUNNER_PID` to every pass it starts:

```bash
echo "${LOOP_RUNNER_PID:-}"
```

- **Set** (a number): you ARE the review lane's own pass, and the runner's
  lock (`$LOG_DIR/$SLUG-loop-review.lock`) is yours: it is what makes you the only
  one. Carry on. A loaded lane, a held lock and a running `loop_runner.sh`
  are you, not a second reviewer.
- **Empty**: you were started by hand. Run
  `scripts/install_loop_runner.sh --status`; if `loop-review` shows
  `loaded:   yes`, stop and report that the lane is running, unless Dane has
  asked for this pass by hand (then every verdict and status write carries
  `--if-status "In review"`, the review's guard on the ticket's status).
  Otherwise carry on.
- **Whenever you stop for this reason**, the first line of your report is
  exactly `LANE STOOD DOWN: <why, in one line>`, and nothing else ever starts
  with those words. The setup wizard reads a new project's first lane passes
  for that line (`npm run onboard:lanes`), never for wording, because a pass
  that is the lane says "I am the lane, not a second one" too.

## Ticket access: the direct script, not the connector

```bash
npm run wavecenter -- queue --status "In review"                                 # FIRST LINE is the one to review
npm run wavecenter -- get --task <id>                                            # the task, the recorded PR, the send-back count
npm run wavecenter -- comments --task <id>                                       # the PR URL and every earlier verdict live here
npm run wavecenter -- verdict --task <id> --pass --if-status "In review" --commit "$(git rev-parse origin/<branch>)" --body-file -   # RECORD THE VERDICT FIRST — the gate reads this
npm run wavecenter -- verdict --task <id> --fail --if-status "In review" --body-file -   # ... or the send-back, same shape
npm run wavecenter -- ask --task <id> --status "Ready to launch" --body-file -   # pass: card + status together
npm run wavecenter -- ask --task <id> --status "Needs your input" --body-file -  # a judgment call only he can settle
npm run wavecenter -- status --task <id> --status Rework --if-status "In review" # send back (assignees auto-cleared)
npm run wavecenter -- comment --task <id> --body-file -                          # a plain note
npm run wavecenter -- waiting [--task <id>]                                      # read-only: is this ACTUALLY waiting on Dane?
```

## The statuses

Eight, in board order: `Requested → Rework → Queued → Building → In review →
Needs your input / Ready to launch → Live`. Review only ever takes from
`In review`. `Requested` is Dane's unspecced request from the tracker page;
no build or review loop touches it.

## The two columns

Detail goes **left** (the description). The **right** column carries only the
operator card. Handing a ticket to Dane is one command, not two: `status`
refuses to set `Ready to launch` or `Needs your input` and points at `ask`:

```
@@ASKED     his own words that caused this ticket, verbatim — never invented
@@WHEN      optional — when and where he said it
@@CONTEXT   the problem and the fix in plain English, 50-100 words (enforced)
@@NEEDED    the specific ask, under a banner he can spot without reading.
            Its LAST line is his move: "Your move: Merge", "Your move: Close"
            or "Your move: Reply", then a short reason (enforced)
            A Reply names answers the page draws as green buttons: quote them
            ("Your move: Reply \"set to 97\" or \"keep 95\""), give letters
            over a lettered list (Reply A or B), or "Reply in VS Code — why".
            One question per card; never "reply here" (no reply box); and
            first ask whether the lane can check the thing itself (WC-376).
@@EVIDENCE  required ONLY when the ask costs money or cannot be undone
```

### A `Ready to launch` card must carry a link he can click

If the work has **any visible surface**, the card names a URL he can open and
says what he should see there. In order of preference (WaveCenter's own
rule, kept from its loop before the move to Spirality's): the **Vercel
preview URL** for the PR, naming the exact page; a published page; or the
exact localhost URL with the command that starts the server. For a change
whose surface is a command, the exact command to paste and the output it
prints. Then two or three lines of **what to look for**, in his words.

**No link, on work with a visible surface, is a review FAILURE** — send it
back. Work with genuinely no visible surface says so in one line (*"nothing to
look at; this is a check that runs in CI"*).

## Workflow

1. **Take the next task.** The first line of `queue --status "In review"`. If
   none, report "nothing to review" and stop. Read the task (`get`) and its
   comments (`comments`) to find the PR the build loop recorded.

2. **Check out the PR in a worktree.** Reuse the build worktree if it is still
   there, or add one from the PR branch:
   `git worktree add .claude/worktrees/<slug>-review -b <branch>-review origin/<branch>`.
   Run `npm ci` if there is a lockfile. Merge `origin/main` in first so you
   test the code as it would land.

   **A conflict is a fast send-back.** If `get` shows `main: ... conflict`
   (the relay's `MAIN MOVED:` note) and that merge of `origin/main` does
   conflict, stop here: `verdict --fail` with "conflicts with main after
   PR #<merged>, in <files>", then `status --status Rework --if-status "In
   review"`. Do not spend a test pass on code that cannot land as it is. If
   the merge goes in cleanly after all, the note is out of date; carry on.

3. **Verify independently — do not trust the build loop's word.**
   - Re-run the gates: `npm run verify`.
   - Run `/code-review` on the branch diff for correctness and quality.
   - **Actually exercise it.** Open the affected screen and walk the task's
     "How to test" steps. A green test suite is not proof the feature works.
   - **A PR that touches `supabase/migrations/`** (WaveCenter's own rule,
     kept from its loop before the move): run `npm run db:test` (the private
     test database on the Mac Mini, rebuilt from the branch's migrations).
     **Never apply a migration to the live database.** A PR whose description
     says it applied its migration to live, or a migration that edits an
     older migration file instead of adding a new one, is a send-back.
   - Check the ticket: are all acceptance criteria met? Any Non-goals
     violated? Every `CLAUDE.md` engineering rule kept (`main` never changed
     unchecked, row-level security on any new table, no secret in browser
     code, the repository or a log, no runtime file writes, a failed save
     says so, an empty screen says why, every tracker write read back)?
   - Check the premise: a defect ticket must cite its mechanism, and where the
     build found the premise wrong, the correction must be on the ticket.
   - **Steps left after the merge have their own ticket.** Read the PR
     body, the ticket's Non-goals and every doc the PR changes for a step
     that can only happen after the merge (a dashboard paste, a setting in
     a live service, a key, a DNS record). Each one must have a follow-up
     ticket, named on an `After the merge: WC-<n> — <name>` line in the PR
     body, that exists, is open, and carries `Waits on: <this ticket>`. A
     PR with such a step and no follow-up ticket is a send-back to
     `Rework`, its first line naming the step ("after-merge step with no
     ticket: <the step>"). WC-257 went `Live` with its live email step
     written only in a sentence of its card, and nothing on the live site
     changed. The rule: `docs/LOOP_ENGINEERING.md`, "Work left after the
     merge gets its own ticket".
   - **This repository is public.** Grep the diff for anything that looks
     like a key, token or password. One hit is a send-back, whatever else is
     right.

4. **Decide — and record the verdict BEFORE you move anything.**

   ```bash
   npm run wavecenter -- verdict --task <id> --pass --if-status "In review" --commit "$(git rev-parse origin/<branch>)" --body-file -
   npm run wavecenter -- verdict --task <id> --fail --if-status "In review" --body-file -   # a send-back names no commit
   ```

   **A PASS names the commit it reviewed (WC-355).** `<branch>` is the pull
   request's branch. Run `git fetch` first, then pass `git rev-parse
   origin/<branch>`: the PR's head on GitHub. Do NOT use `git rev-parse HEAD`:
   when step 2 merged `origin/main` into the review worktree, HEAD is a local
   merge commit GitHub has never seen, and the door would refuse it. The relay
   merges only when the newest PASS carries a `Reviewed commit:` line; without
   `--commit` the door refuses the PASS (exit 2). If it exits 3 with "something
   was pushed after the review", the PR moved under you: fetch, re-review the
   new commits, and run it again with the new head.

   **`--if-status` is required, and it is the guard that matters.** A review
   takes minutes, and the ticket may have moved meanwhile. If the command
   exits 3, **re-read and stand down**: do not write the verdict, do not move
   the status, take the next task.

   `Ready to launch` is Dane's "safe to merge" signal, and `ask`/`status` both
   **refuse** to set it unless the newest verdict on the ticket is a PASS.

   `--body-file -` takes your one-line reason on stdin — what you ran, what
   you walked through, what convinced you. Then:

   - **Pass** → `ask --status "Ready to launch"`. `@@ASKED` carries the
     instruction the ticket came from; `@@CONTEXT` says in 50-100 words what
     changed and what he will see; `@@NEEDED` is the merge approval, with the
     PR link, the preview link, the exact address and clicks to check it, and
     **how to merge**, in exactly these words:

     > **To merge:** reply with one of the merge phrases as the whole comment
     > and nothing else — `merge`, `merge it`, `ship it` or `approve` (the
     > list is `mergePhrases` in `spirality.project.json`). The relay
     > (`com.wavecenter.relay`, every 10 minutes) re-checks every gate, merges
     > PR #N and moves this ticket. "merge PR #N" is *not* a phrase and does
     > nothing. If `./scripts/install_loop_runner.sh --status` says the relay
     > is not loaded on the Mini, tell a session **"merge PR #N"** instead.

     (Write it into the card as plain lines, not a blockquote — ClickUp deletes
     `> ` lines.) Then end `@@NEEDED` with **`Your move: Merge — PR #N`**: the
     ticket page draws the Merge button from that line. Do **NOT** merge.

     **A PR with a follow-up ticket:** the card names it (`After the merge:
     WC-<n> — <name>, queued, waits on this merge`) instead of describing
     the step in a sentence, so the step stays open where he sees it.

     **A ticket with nothing of its own to merge** (a catch-up ticket whose
     work landed when the PR it unstuck merged, as Spirality's SP-64 did) is not a merge
     approval. Say what landed, then end with **`Your move: Close — <why its
     work is live>`**; the page shows a Close button and the relay moves it to
     Live once that PR is merged. Never tell him to move the ticket himself.
   - **Fail, and a machine can fix it** → `verdict --fail` first (its FIRST
     LINE is the reason the board shows — one short clause), then
     `status --status Rework --if-status "In review"`. Do not fix it yourself
     inside the review step — keep build and review separate.

     **`verdict --fail` refuses on what would be the fourth send-back** (exit
     3) and prints what each round found. Three rounds means the **spec** is
     wrong, not the build: `ask --status "Needs your input"` with all three
     rounds named one line each and `@@NEEDED` offering named options
     (respec / split / drop).
   - **Fail, and only a human can settle it** (ambiguous task, contradictory
     acceptance criteria, a project decision) → `ask --status "Needs your
     input"` with named options to choose between.

5. **Report** the task and your verdict, then finish.

## Guardrails

- **Never merge autonomously.** `Ready to launch` ≠ merged. Dane merges by
  writing a merge phrase on the ticket (the relay is his hands and re-checks
  every gate, `verify` included) or by telling a session to. The review loop
  never does.
- **Only Dane moves a task out of `Ready to launch` or `Needs your input`.**
- **Independence is the whole point.** Re-run everything; don't rubber-stamp.
- **Never write a verdict past a refused guard.**
- **Never force a fourth send-back through.** `--fourth-round-anyway` is a
  written claim for the case where Dane has already settled the ticket.
- **A gap you noticed is not a ticket.** A finding outside this PR goes in
  your verdict note and your run report, not into the queue, unless a real
  failure actually cost something.
- If the PR has merge conflicts with main, send it back to `Rework` with a
  note — don't resolve conflicts blind.
- Keep review comments plain-language and specific enough that the next build
  pass can act on them without re-reading the code.
