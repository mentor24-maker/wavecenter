#!/bin/bash
# Run one Spirality loop skill on a fixed interval, forever.
#
#   loop_runner.sh <skill-name> [interval-seconds]
#
# A seed-sized copy of StarCaster's scripts/loop_runner.sh: the lock, the
# pull-before-pass, the time limit and the honest END line are kept; the
# queue-paced sleeping and heartbeat are left out until Spirality has an
# incident that needs them. The usage check (WC-371, scripts/lib/usageCheck.mjs)
# is WaveCenter's own, the same one as scripts/loop_runner.sh, and runs only
# while the project config says "usageLimitSleep": true.
#
# It carries Spirality's SP-385 token step (WC-181), the same one as
# scripts/loop_runner.sh: every pass signs in to Claude with the long-lived
# CLAUDE_CODE_OAUTH_TOKEN from Doppler (this project's manifest:
# wavecenter/dev) when one is stored, and on this machine's own sign-in
# otherwise (scripts/lib/claude_token.sh).
#
# Each iteration is a FRESH headless Claude Code session started in the main
# checkout. Every loop skill picks the next ticket from the tracker on each run,
# so there is no state to carry between runs, and a crashed run costs one
# interval rather than the whole night.
#
# --allowedTools is used instead of --dangerously-skip-permissions so the
# repo's PreToolUse hook (no edits on main) still applies. A headless run
# cannot answer a permission prompt, so anything not listed is refused and
# the run continues.
#
# Every project-specific name (the log folder, the short name each log and
# lock starts with, the launchd label) comes from the project config through
# scripts/project_config.mjs, the way the installer and run_relay.sh read
# them; nothing here names a project.
set -u

# launchd hands the job almost no environment. Set the PATH once, here.
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

SKILL=${1:?usage: loop_runner.sh <skill-name> [interval-seconds]}
INTERVAL=${2:-1800}

# The repo is WHERE THIS SCRIPT LIVES, never a path typed from memory, and it
# must be the MAIN checkout: a worktree is deleted when its work ships.
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -f "$REPO/.git" ] && grep -q '^gitdir:.*worktrees' "$REPO/.git" 2>/dev/null; then
  echo "[loop-runner] Refusing to run from a worktree ($REPO) — worktrees are deleted when their work ships." >&2
  exit 1
fi

cd "$REPO" || exit 1

SLUG="$(node "$REPO/scripts/project_config.mjs" projectSlug)" || { echo "[loop-runner] could not read projectSlug from the project config" >&2; exit 1; }
LOG_DIR="$(node "$REPO/scripts/project_config.mjs" logDir)" || { echo "[loop-runner] could not read logDir from the project config" >&2; exit 1; }
PREFIX="$(node "$REPO/scripts/project_config.mjs" launchdPrefix)" || { echo "[loop-runner] could not read launchdPrefix from the project config" >&2; exit 1; }
# Empty when the project runs no tracker: the restart step then does nothing.
TRACKER_PORT="$(node "$REPO/scripts/project_config.mjs" trackerPort)" || { echo "[loop-runner] could not read trackerPort from the project config" >&2; exit 1; }
LOG="$LOG_DIR/$SLUG-$SKILL.log"
LOCK="$LOG_DIR/$SLUG-$SKILL.lock"
mkdir -p "$LOG_DIR"
CLAUDE_BIN="${CLAUDE_BIN:-$(command -v claude || echo "$HOME/.local/bin/claude")}"

# This loop's own tracker sign-in (docs/TRACKER_MVP.md, "Running it"): the
# NAME of its Doppler secret, e.g. loop-build -> TRACKER_TOKEN_LOOP_BUILD.
# The door reads the value inside its own `doppler run`, so the token never
# enters this session's environment or its log.
export TRACKER_TOKEN_NAME="TRACKER_TOKEN_$(printf '%s' "$SKILL" | tr 'a-z-' 'A-Z_')"

# One runner per skill. A lock counts as held only when its pid is alive AND is
# this kind of runner (scripts/lib/lock_holder.sh, WC-357); a stale one is
# announced and taken over, so a reboot never leaves the lane dead behind a
# lock nobody holds, even when its pid now belongs to another program.
# shellcheck source=lib/lock_holder.sh
source "$REPO/scripts/lib/lock_holder.sh"
lock_acquire "$LOCK" "project_lane_runner\\.sh +$SKILL( |\$)" "$LOG"
case $? in
  0) ;;
  1) echo "[loop-runner] $SKILL is already running (pid $LOCK_HOLDER_PID, lock: $LOCK). Refusing to start a second."
     exit 1 ;;
  *) echo "[loop-runner] the lock could not be taken. Stopping." >&2; exit 1 ;;
esac
# The pass reads this to know it is the runner's pass, not a hand-run session:
# only a claim made under the build runner writes the claim marker that lets
# the next pass hand back a ticket a dead pass left in Building (SP-101).
export LOOP_RUNNER_PID="$$"

# The sync lock every lane takes around pull + npm ci (the only lock the lanes
# share; each lane's own lock above is its alone). Wait up to 10 minutes
# for another lane; a lock whose pid is gone is cleared, as above.
SYNC_LOCK="$LOG_DIR/$SLUG-sync.lock"
take_sync_lock() { lock_acquire_waiting "$SYNC_LOCK" 600; }

# A template with X's, the one form macOS and GNU mktemp both accept.
PASS_OUT="$(mktemp "${TMPDIR:-/tmp}/$SLUG-pass.XXXXXX")"
trap 'rm -rf "$LOCK" "$PASS_OUT" 2>/dev/null; [ "$(cat "$SYNC_LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$SYNC_LOCK"' EXIT

# shellcheck source=lib/claude_token.sh
source "$REPO/scripts/lib/claude_token.sh"
# shellcheck source=lib/lane_doppler.sh
source "$REPO/scripts/lib/lane_doppler.sh"
# shellcheck source=lib/back_to_main.sh
source "$REPO/scripts/lib/back_to_main.sh"
# shellcheck source=lib/usage_check.sh
source "$REPO/scripts/lib/usage_check.sh"
# shellcheck source=lib/claude_accounts.sh
source "$REPO/scripts/lib/claude_accounts.sh"
# A pull that changes a file the tracker server loads restarts it, so it runs the new code (SP-150).
# shellcheck source=lib/tracker_restart.sh
source "$REPO/scripts/lib/tracker_restart.sh"

while true; do
  # Where main was before this pass synced: noted BEFORE step 0, because that
  # step can fast-forward main itself, and a tracker change it brings in must
  # count too (SP-150).
  BEFORE="$(git rev-parse HEAD 2>/dev/null)"

  # 0. A checkout left on a branch that has merged and gone from origin (a new
  #    project's lanes run from its setup branch until it merges) goes
  #    back to main, under the sync lock, so the pull below can run.
  if [ "$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" != "main" ] && [ -z "$(git status --porcelain)" ]; then
    if take_sync_lock; then
      MOVED="$(back_to_main_if_merged)"
      [ -n "$MOVED" ] && echo "[loop-runner] $(date "+%H:%M:%S") $MOVED" >> "$LOG"
      rm -rf "$SYNC_LOCK"
    fi
  fi

  # 1. A timid pull: only main, only a clean tree, only fast-forward. A refusal
  #    is logged but never blocks the pass. Every lane shares this checkout, so
  #    the pull and `npm ci` happen under one shared lock: two at once collide
  #    on .git/index.lock and rebuild node_modules under each other.
  if [ "$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" = "main" ] && [ -z "$(git status --porcelain)" ]; then
    if take_sync_lock; then
      git pull -q --ff-only origin main >> "$LOG" 2>&1 || echo "[loop-runner] $(date "+%H:%M:%S") pull of main refused (see above) — running on the checkout as it is" >> "$LOG"
      # Dependencies follow the lockfile, so a merged change to package.json takes effect on the next pass.
      npm ci --silent >> "$LOG" 2>&1 || echo "[loop-runner] $(date "+%H:%M:%S") npm ci failed — running with the node_modules already present" >> "$LOG"
      # After npm ci, so a merge that adds a dependency restarts onto it.
      RESTARTED="$(restart_tracker_if_changed "$BEFORE" "$(git rev-parse HEAD 2>/dev/null)" "$PREFIX" "$TRACKER_PORT")"
      [ -n "$RESTARTED" ] && echo "[loop-runner] $(date "+%H:%M:%S") $RESTARTED" >> "$LOG"
      rm -rf "$SYNC_LOCK"
    else
      echo "[loop-runner] $(date "+%H:%M:%S") another lane held the sync lock for 10 minutes — not pulling this pass" >> "$LOG"
    fi
  else
    echo "[loop-runner] $(date "+%H:%M:%S") main checkout is not on a clean main — not pulling. Every pass runs stale code until it is put back on main." >> "$LOG"
  fi

  # The lanes' own Doppler token (WC-358): read first, so the Claude sign-in
  # read below and the whole pass use it, not the machine's own Doppler login.
  read_lane_doppler_token
  # Which stored Claude account this pass signs in to, with the usage check
  # (WC-371) run on it (WC-374): an account at or over the cutoff is marked out
  # and the next is tried; every one out is the sleep below, until the
  # earliest reset. With no account stored, the one CLAUDE_CODE_OAUTH_TOKEN,
  # as before. The usage line is logged inside select_claude_account.
  # The usage check (WC-371): at or over the cutoff, no Claude run; a dated
  # SKIP line (never START or END) and a sleep until the window resets.
  # Anything else, an unknown included, starts the pass.
  select_claude_account
  if [ "$USAGE_VERDICT" = "over" ]; then
    CLAUDE_TOKEN=""
    LANE_DOPPLER_TOKEN=""
    echo "===== $(date "+%Y-%m-%d %H:%M:%S") SKIP /$SKILL (usage check: $USAGE_LINE) =====" >> "$LOG"
    # In turns of at most the lane's normal interval, then round the loop again
    # (pull, then the check), so a changed cutoff is seen within one interval.
    USAGE_NAP="$USAGE_SECONDS"
    [ "$USAGE_NAP" -gt "$INTERVAL" ] && USAGE_NAP="$INTERVAL"
    echo "[loop-runner] $(date "+%H:%M:%S") sleeping ${USAGE_NAP}s before the next /$SKILL" >> "$LOG"
    sleep "$USAGE_NAP"
    continue
  fi
  echo "" >> "$LOG"
  echo "===== $(date "+%Y-%m-%d %H:%M:%S") START /$SKILL =====" >> "$LOG"
  echo "[loop-runner] $(date "+%H:%M:%S") $TOKEN_LINE" >> "$LOG"
  echo "[loop-runner] $(date "+%H:%M:%S") $LANE_DOPPLER_LINE" >> "$LOG"
  # The pass's output goes to the log as it happens AND to its own file, so
  # the sign-in check below reads this pass only, not an older one.
  # The time limit writes what the pass was running into this file when it has
  # to stop it; the pass's own report never arrives in that case. Cleared
  # first, so a stop never reports the previous stop's snapshot.
  SNAPSHOT="$LOG_DIR/$SLUG-$SKILL.timeout-snapshot"
  rm -f "$SNAPSHOT"
  # The token is exported inside this subshell only, so the pass gets it in
  # its environment and nothing else the runner starts ever does.
  (
    if [ -n "$CLAUDE_TOKEN" ]; then export CLAUDE_CODE_OAUTH_TOKEN="$CLAUDE_TOKEN"; fi
    CLAUDE_TOKEN=""
    if [ -n "$LANE_DOPPLER_TOKEN" ]; then export DOPPLER_TOKEN="$LANE_DOPPLER_TOKEN"; fi
    LANE_DOPPLER_TOKEN=""
    RUN_WITH_TIME_LIMIT_SNAPSHOT="$SNAPSHOT" \
    "$REPO/scripts/run_with_time_limit.sh" "${LOOP_PASS_LIMIT_SECONDS:-7200}" -- \
      "$CLAUDE_BIN" -p "/$SKILL" \
      --allowedTools Bash Edit Write Read Glob Grep Task TodoWrite WebFetch
  ) 2>&1 | tee "$PASS_OUT" >> "$LOG"
  CODE=${PIPESTATUS[0]}
  # Which sign-in the pass ran on, for the sign-in check below; the value is dropped.
  USED_TOKEN=""
  [ -n "$CLAUDE_TOKEN" ] && USED_TOKEN=yes
  CLAUDE_TOKEN=""
  LANE_DOPPLER_TOKEN=""
  # `claude -p` exits 0 whenever it produced output, so the code is a fact
  # about the process, not a verdict on the pass. The pass's own report is.
  echo "===== $(date "+%Y-%m-%d %H:%M:%S") END /$SKILL (exit $CODE — not a verdict; the pass's report above is) =====" >> "$LOG"
  # A pass the time limit stopped has no report, so the door is asked to say
  # what it was doing, on the ticket the pass held (WaveCenter's own door,
  # scripts/door/lanes.mjs). It never fails the runner: whatever it answers
  # is logged and the runner carries on.
  if [ "$CODE" -eq 124 ]; then
    npm run --silent wavecenter -- pass-timeout --pass "$SKILL" \
      --limit "${LOOP_PASS_LIMIT_SECONDS:-7200}" --snapshot "$SNAPSHOT" \
      >> "$LOG" 2>&1 || true
    echo "[loop-runner] the pass hit the ${LOOP_PASS_LIMIT_SECONDS:-7200}s time limit and was stopped; if it held a ticket still in Building, the next build pass hands it back (pass-reconcile), so nothing needs doing by hand." >> "$LOG"
  fi
  # Only Claude's own sign-in errors, and only in this pass's last lines: a
  # pass that merely mentions "not logged in" (gh, supabase) is not one.
  if tail -20 "$PASS_OUT" | grep -qiE "OAuth session expired|Failed to authenticate|Invalid API key|Please run /login"; then
    # The fix depends on which sign-in failed (SP-385): a lost or ended
    # long-lived token is replaced, and the next pass reads the new one with no
    # restart; this machine's own sign-in is renewed in a browser. The token is
    # stored from Spirality's folder; wavecenter/dev only refers to it.
    if [ -n "$USED_TOKEN" ]; then
      echo "[loop-runner] $(date "+%H:%M:%S") THIS PASS COULD NOT SIGN IN TO CLAUDE with $CLAUDE_TOKEN_KEY from Doppler $TOKEN_PROJECT/$TOKEN_CONFIG. Nothing will change until the account holder makes a new token on this machine (claude setup-token) and stores it (bash ~/WebApps/spirality/scripts/claude_token_to_doppler.sh); the next pass reads it, or restart this job now: launchctl kickstart -k gui/$(id -u)/$PREFIX.$SKILL" >> "$LOG"
    else
      echo "[loop-runner] $(date "+%H:%M:%S") THIS PASS COULD NOT SIGN IN TO CLAUDE. Nothing will change until a person signs in on this machine. Best: make a long-lived token for unattended jobs (claude setup-token) and store it (bash ~/WebApps/spirality/scripts/claude_token_to_doppler.sh), which the next pass reads; or sign in again (claude login) and restart this job: launchctl kickstart -k gui/$(id -u)/$PREFIX.$SKILL" >> "$LOG"
    fi
  fi

  # A pass Claude's own usage limit closed marks its account out (WC-374).
  mark_account_if_limit_closed "$PASS_OUT"
  CLAUDE_ACCOUNT_USED=""

  echo "[loop-runner] $(date "+%H:%M:%S") sleeping ${INTERVAL}s before the next /$SKILL" >> "$LOG"
  sleep "$INTERVAL"
done
