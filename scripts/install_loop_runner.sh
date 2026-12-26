#!/bin/bash
#
# Install (or remove) the Spirality loop jobs on THIS machine: loop-build,
# loop-review and loop-intake (each a launchd agent that keeps the committed
# runner alive, with its own lock and log), WaveCenter's own loop-handoff
# lane run the same way (it files the tasks members tick for AI agents into
# the queue, .claude/skills/loop-handoff),
# the relay (a launchd agent started every minute, which runs a pass when its
# wake time from the Settings page is up: every ten minutes by default),
# WaveCenter's own ai-rating lane (one pass every 30 minutes that rates the
# tasks that need it, scripts/rating_lane.sh), its Evolution lane (one pass
# every 10 minutes that takes the picture of each merged change,
# scripts/evolution_lane.sh) and, when
# the project config names a trackerPort, the tracker (a kept-alive web
# server, docs/TRACKER_MVP.md) with its nightly database backup.
#
#   ./scripts/install_loop_runner.sh              # install them all here
#   ./scripts/install_loop_runner.sh --status     # installed? running? locks? last pass?
#   ./scripts/install_loop_runner.sh --uninstall  # remove them all from here
#
# Copied from StarCaster's installer. launchd starts a job at load, restarts a
# kept-alive one if it dies, and survives a reboot; a screen session does none
# of that. Labels are <launchdPrefix>.<job>, read from the project config, so
# a project's jobs sit beside another project's on the same machine without
# touching them.
#
# Every path is derived from where this script lives or read from the project
# config, never typed in.

set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The lanes that run a Claude skill in a kept-alive loop, and the relay,
# which is a plain node pass on a timer. Different plist shapes, one installer.
SKILLS=(loop-build loop-review loop-intake loop-handoff)
# loop-handoff is WaveCenter's own lane, not Spirality's (WC-163). It signs in
# to the tracker as its own seat, TRACKER_TOKEN_LOOP_HANDOFF, which exists
# only because spirality.project.json names it in "projectLanes" (SP-180).
RELAY=relay
# WaveCenter's own lane, beside Spirality's: rate the tasks that need it
# (scripts/rating_lane.sh, Dane 2026-11-04). One pass on a timer, like the relay.
RATING=ai-rating
# WaveCenter's Evolution lane: the picture of each change merged into main
# (scripts/evolution_lane.sh, WC-165). The relay merges and runs no step of
# WaveCenter's, so the pictures run on its own timer, the relay's interval.
EVOLUTION=evolution
TRACKER=tracker
BACKUP=tracker-backup
# When the nightly backup runs, in the machine's own time zone.
BACKUP_HOUR=3
BACKUP_MINUTE=15

# The PATH launchd gives the jobs. The installer checks the tools against
# THIS, not its own shell's PATH, because launchd is what will run them.
LAUNCHD_PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.local/bin"

# The project's values: the label prefix, the log folder and the short name
# every log and lock file starts with (CLAUDE.md engineering rule 2).
config_value() { PATH="$LAUNCHD_PATH" node "$REPO/scripts/project_config.mjs" "$1"; }
PREFIX="$(config_value launchdPrefix)"
LOG_DIR="$(config_value logDir)"
SLUG="$(config_value projectSlug)"
# The tracker's settings. An empty port means this project runs no tracker
# service here, and every tracker step below is skipped.
TRACKER_PORT="$(config_value trackerPort)"
TRACKER_HOST="$(config_value trackerHost)"
TRACKER_DATA_DIR="$(config_value trackerDataDir)"
TRACKER_DB="$TRACKER_DATA_DIR/tracker.db"
TRACKER_BACKUP_DIR="$TRACKER_DATA_DIR/backups"
tracker_configured() { [ -n "$TRACKER_PORT" ]; }

# How often each job wakes by default, in seconds. The numbers live in one
# place, scripts/lib/loopSchedule.mjs, which the tracker's Pipeline Status pod
# reads too (SP-168). The wake time set on the Settings page (SP-236) wins
# over them once a job has read it, with no plist rewrite: a lane reads it
# before every sleep, and the relay's tick (relay_tick) reads it after every
# pass. WaveCenter's own lanes are not in loopSchedule.mjs (a copied file) and
# have no wake time on the Settings page, so their fixed intervals stay here.
interval_of() {
  case "$1" in
    loop-handoff) echo 600 ;;
    ai-rating)   echo 1800 ;;
    evolution)   echo 600 ;;
    *)           PATH="$LAUNCHD_PATH" node "$REPO/scripts/lib/loopSchedule.mjs" interval "$1" ;;
  esac
}
relay_tick() { PATH="$LAUNCHD_PATH" node "$REPO/scripts/lib/loopSchedule.mjs" tick; }
# The runner a kept-alive lane runs on. Spirality's lanes run on
# scripts/loop_runner.sh, which asks the Settings page for a pause switch
# before every pass and treats a lane with no switch as paused. The Settings
# page has no switch for WaveCenter's own loop-handoff lane, so it keeps the
# fixed-interval runner it ran on before (scripts/project_lane_runner.sh,
# Spirality's 418fe69 runner byte for byte; WC-177).
runner_of() {
  case "$1" in
    loop-handoff) echo "$REPO/scripts/project_lane_runner.sh" ;;
    *)            echo "$REPO/scripts/loop_runner.sh" ;;
  esac
}
# A lane's own time limit for one pass, when it is not the runner's default
# (7200 s). The runner reads it as LOOP_PASS_LIMIT_SECONDS, set in the lane's
# plist below, so the runner itself stays Spirality's copy. A hand-off pass
# only files one ticket, so a frozen one is stopped after 15 minutes, as
# before the move to Spirality's loop (review of WC-162, round 3).
limit_of() {
  case "$1" in
    loop-handoff) echo 900 ;;
    *)            echo "" ;;
  esac
}
# The plist environment pairs that give a lane its own time limit, if any.
limit_env() {
  local limit; limit="$(limit_of "$1")"
  if [ -n "$limit" ]; then echo "LOOP_PASS_LIMIT_SECONDS $limit"; fi
}
# gh_signed_in_as and gh_state: is the GitHub command-line tool signed in?
# shellcheck source=lib/gh_auth.sh
source "$REPO/scripts/lib/gh_auth.sh"
# loaded_line and reload_job: read launchd's list safely, and replace a job
# only once the old one is really gone.
# shellcheck source=lib/launchd_reload.sh
source "$REPO/scripts/lib/launchd_reload.sh"
# lane_state: is a looping lane's live runner asleep between passes or working?
# shellcheck source=lib/lane_state.sh
source "$REPO/scripts/lib/lane_state.sh"

label_of() { echo "$PREFIX.$1"; }
plist_of() { echo "$HOME/Library/LaunchAgents/$(label_of "$1").plist"; }
log_of() { echo "$LOG_DIR/$SLUG-$1.log"; }
lock_of() { echo "$LOG_DIR/$SLUG-$1.lock"; }
wake_of() { echo "$LOG_DIR/$SLUG-$1.wake"; }

status_one() {
  local job="$1" label plist lock log line
  label="$(label_of "$job")"; plist="$(plist_of "$job")"
  lock="$(lock_of "$job")"; log="$(log_of "$job")"
  echo "── $job"
  if [ -f "$plist" ]; then echo "schedule: INSTALLED at $plist"; else echo "schedule: not installed on this machine"; fi
  line="$(loaded_line "$label")"
  if [ -n "$line" ]; then
    echo "loaded:   yes — $line"
    if [ "$job" = "$RELAY" ]; then
      echo "          (columns: PID, last exit code, label. '-' for PID means not running right now, which is normal between passes; launchd starts it every $(relay_tick)s and it runs a pass when its wake time is up, $(interval_of "$job")s unless the Settings page says otherwise.)"
    elif [ "$job" = "$RATING" ] || [ "$job" = "$EVOLUTION" ]; then
      echo "          (columns: PID, last exit code, label. '-' for PID means not running right now, which is normal between passes; it wakes every $(( $(interval_of "$job") / 60 )) minutes.)"
    else
      echo "          (columns: PID, last exit code, label. A PID here means the runner is alive right now.)"
    fi
  else
    echo "loaded:   no"
  fi
  local state=""
  if [ -d "$lock" ]; then
    local pid; pid="$(cat "$lock/pid" 2>/dev/null || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      # Only the four looping lanes sleep between passes inside one long-lived
      # runner. The others are one pass per launchd start (WC-390).
      case " ${SKILLS[*]} " in
        *" $job "*)
          state="$(lane_state "$pid" "$log" 2>/dev/null || echo unknown)"
          case "$state" in
            "asleep unknown") echo "lock:     held by live pid $pid — asleep between passes (next pass time unknown)" ;;
            asleep\ *)        echo "lock:     held by live pid $pid — asleep between passes, next pass due $(date -r "${state#asleep }" '+%Y-%m-%d %H:%M')" ;;
            working)          echo "lock:     held by live pid $pid — a pass is working" ;;
            *)                echo "lock:     held by live pid $pid — cannot tell whether it is asleep or working"; state=unknown ;;
          esac ;;
        *) echo "lock:     held by live pid $pid — a pass is working" ;;
      esac
    else echo "lock:     STALE (pid ${pid:-unrecorded} is gone) — the next start clears it"; fi
  else
    echo "lock:     none"
  fi
  # A lane's wake file (SP-219): the runner ends its sleep on it within seconds,
  # so one still here means the runner is mid-pass, or not running at all.
  if [ "$job" != "$RELAY" ] && [ -e "$(wake_of "$job")" ]; then
    local sent; sent="$(date -r "$(wake_of "$job")" '+%Y-%m-%d %H:%M' 2>/dev/null || echo unknown)"
    if [ "$job" = "loop-handoff" ]; then
      # scripts/project_lane_runner.sh never reads or clears a wake file.
      echo "wake:     file at $(wake_of "$job") (sent $sent) is ignored — this lane does not use wake files and starts its next pass at its normal time"
    else
      case "$state" in
        asleep*)  echo "wake:     waiting at $(wake_of "$job") (sent $sent) — the lane is asleep and wakes within seconds" ;;
        working)  echo "wake:     waiting at $(wake_of "$job") (sent $sent) — the next pass starts as soon as this one ends" ;;
        *)        echo "wake:     waiting at $(wake_of "$job") (sent $sent) — cannot tell whether the lane is asleep or mid-pass; it is read at the next gap between passes" ;;
      esac
    fi
  fi
  if [ -f "$log" ]; then
    echo "log:      $log (last modified $(date -r "$log" '+%Y-%m-%d %H:%M'))"
    if [ "$job" = "$RELAY" ]; then
      echo "last pass: $(grep -E "START relay" "$log" | tail -1 | sed 's/=//g' | xargs || echo '(none yet)')"
      echo "last end:  $(grep -E "END relay" "$log" | tail -1 | sed 's/=//g' | xargs || echo '(none yet)')"
      # The newest line of the application checks the relay runs after its
      # own pass (SP-274), so Dane can see when they last ran and what said.
      # A log with none yet is normal: grep finds nothing, and under pipefail
      # that would end the whole --status here, so it is caught.
      local checks; checks="$(grep -E '^app-checks:' "$log" | tail -1 | sed 's/^app-checks: *//' || true)"
      echo "app-checks: ${checks:-(none yet)}"
    else
      echo "last pass: $(grep -E "START /$job" "$log" | tail -1 | sed 's/=//g' | xargs || echo '(none yet)')"
    fi
  else
    echo "log:      $log (nothing written yet)"
  fi
}

# The runners only pull when the checkout is a clean main. On anything else
# every pass runs stale code and says so in one quiet log line, so say it
# loudly here instead.
checkout_state() {
  local branch dirty
  branch="$(git -C "$REPO" rev-parse --abbrev-ref HEAD 2>/dev/null || echo '?')"
  dirty="$(git -C "$REPO" status --porcelain 2>/dev/null)"
  if [ "$branch" = "main" ] && [ -z "$dirty" ]; then
    echo "checkout: $REPO on a clean main — each pass pulls the latest merged work"
  else
    echo "checkout: $REPO on branch '$branch'$([ -n "$dirty" ] && echo ', with uncommitted changes')"
    echo "WARNING:  the runners only pull a clean main, so every pass runs THIS code and never"
    echo "          picks up merged work. Put it back: git -C $REPO checkout main && git -C $REPO pull"
  fi
}

# The address to knock on: the configured host, or this machine itself when
# the server listens on every address.
tracker_url() {
  local host="$TRACKER_HOST"
  if [ "$host" = "0.0.0.0" ]; then host=127.0.0.1; fi
  echo "http://$host:$TRACKER_PORT"
}

status_job_header() {
  local job="$1" label plist line
  label="$(label_of "$job")"; plist="$(plist_of "$job")"
  echo "── $job"
  if [ -f "$plist" ]; then echo "schedule: INSTALLED at $plist"; else echo "schedule: not installed on this machine"; fi
  line="$(loaded_line "$label")"
  if [ -n "$line" ]; then echo "loaded:   yes — $line"; else echo "loaded:   no"; fi
}

status_tracker() {
  local log code newest
  if ! tracker_configured; then
    echo "── $TRACKER"
    echo "tracker:  not run by this project (no trackerPort in the project config)"
    return
  fi
  status_job_header "$TRACKER"
  echo "          (columns: PID, last exit code, label. A PID here means the server is up right now.)"
  # /me without a token answers 401: the tracker's own answer to a knock with
  # no key. Silence, or any other answer, means it is not the tracker there.
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$(tracker_url)/me" 2>/dev/null || true)"
  if [ "$code" = "401" ]; then
    echo "answers:  yes — $(tracker_url) (listening on $TRACKER_HOST:$TRACKER_PORT)"
  else
    echo "answers:  NO — nothing answered at $(tracker_url)${code:+ (got HTTP $code)}"
  fi
  if [ -f "$TRACKER_DB" ]; then echo "database: $TRACKER_DB ($(du -h "$TRACKER_DB" | cut -f1 | xargs))"
  else echo "database: $TRACKER_DB (not created yet; the server makes it on first start)"; fi
  log="$(log_of "$TRACKER")"
  if [ -f "$log" ]; then echo "log:      $log (last modified $(date -r "$log" '+%Y-%m-%d %H:%M'))"
  else echo "log:      $log (nothing written yet)"; fi

  status_job_header "$BACKUP"
  echo "          (runs nightly at $(printf '%02d:%02d' "$BACKUP_HOUR" "$BACKUP_MINUTE"); '-' for PID is normal between runs.)"
  newest="$(ls -1 "$TRACKER_BACKUP_DIR"/tracker-*.db 2>/dev/null | tail -1 || true)"
  if [ -n "$newest" ]; then
    echo "backups:  $(ls -1 "$TRACKER_BACKUP_DIR"/tracker-*.db | wc -l | xargs) in $TRACKER_BACKUP_DIR, newest $(basename "$newest")"
  else
    echo "backups:  none yet in $TRACKER_BACKUP_DIR"
  fi
  log="$(log_of "$BACKUP")"
  if [ -f "$log" ]; then echo "last run: $(grep -E 'backup (OK|FAILED)' "$log" | tail -1 || echo '(none yet)')"
  else echo "last run: (none yet)"; fi
}

# The headless browser the Evolution lane photographs with, in Playwright's
# cache for this user. Checked the way the capture uses it: start it the
# same way (chromium.launch()) and close it again.
status_browser() {
  echo "── headless browser (Evolution pictures)"
  if (cd "$REPO" && PATH="$LAUNCHD_PATH" "$REPO/scripts/run_with_time_limit.sh" 60 -- node -e "require('playwright').chromium.launch().then((b) => b.close())" >/dev/null 2>&1); then
    echo "browser:  installed — it starts and closes"
  else
    echo "browser:  NOT WORKING — it would not start, so every Evolution pass fails until it does; the installer puts it in (npx playwright install chromium-headless-shell)"
  fi
}

status() {
  echo "project:  $SLUG (labels $PREFIX.*, logs in $LOG_DIR)"
  checkout_state
  PATH="$LAUNCHD_PATH" node "$REPO/scripts/lib/claudeTrust.mjs" check "$REPO" || true
  gh_state
  for s in "${SKILLS[@]}"; do status_one "$s"; done
  status_one "$RELAY"
  status_one "$RATING"
  status_one "$EVOLUTION"
  status_browser
  status_tracker
}

# The tracker server (kept alive, like the lanes) and its nightly backup (on
# a calendar, like nothing else here). Appends to not_loaded on failure.
install_tracker() {
  local node label plist log
  node="$(PATH="$LAUNCHD_PATH" command -v node)"
  mkdir -p "$TRACKER_DATA_DIR" "$TRACKER_BACKUP_DIR"

  label="$(label_of "$TRACKER")"; plist="$(plist_of "$TRACKER")"; log="$(log_of "$TRACKER")"
  cat > "$plist" <<PLIST_BODY
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$label</string>
    <key>ProgramArguments</key>
    <array>
        <string>$node</string>
        <string>--disable-warning=ExperimentalWarning</string>
        <string>$REPO/tracker/server.mjs</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$REPO</string>
    <key>KeepAlive</key>
    <true/>
    <key>RunAtLoad</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>10</integer>
$(plist_env TRACKER_DB "$TRACKER_DB" TRACKER_PORT "$TRACKER_PORT" TRACKER_HOST "$TRACKER_HOST")
    <key>StandardOutPath</key>
    <string>$log</string>
    <key>StandardErrorPath</key>
    <string>$log</string>
</dict>
</plist>
PLIST_BODY
  if reload_job "$label" "$plist"; then
    echo "Installed $label — kept alive, listening on $TRACKER_HOST:$TRACKER_PORT, database $TRACKER_DB, log $log."
  else
    not_loaded+=("$label")
  fi

  label="$(label_of "$BACKUP")"; plist="$(plist_of "$BACKUP")"; log="$(log_of "$BACKUP")"
  cat > "$plist" <<PLIST_BODY
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$label</string>
    <key>ProgramArguments</key>
    <array>
        <string>$node</string>
        <string>--disable-warning=ExperimentalWarning</string>
        <string>$REPO/tracker/backup.mjs</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$REPO</string>
    <key>StartCalendarInterval</key>
    <dict>
        <key>Hour</key>
        <integer>$BACKUP_HOUR</integer>
        <key>Minute</key>
        <integer>$BACKUP_MINUTE</integer>
    </dict>
$(plist_env TRACKER_DB "$TRACKER_DB" TRACKER_BACKUP_DIR "$TRACKER_BACKUP_DIR")
    <key>StandardOutPath</key>
    <string>$log</string>
    <key>StandardErrorPath</key>
    <string>$log</string>
</dict>
</plist>
PLIST_BODY
  if reload_job "$label" "$plist"; then
    echo "Installed $label — nightly at $(printf '%02d:%02d' "$BACKUP_HOUR" "$BACKUP_MINUTE") into $TRACKER_BACKUP_DIR (newest 14 kept), log $log."
  else
    not_loaded+=("$label")
  fi
}

uninstall() {
  # The tracker jobs are removed whether or not the config still names them;
  # their database and backups are left where they are.
  for s in "${SKILLS[@]}" "$RELAY" "$RATING" "$EVOLUTION" "$TRACKER" "$BACKUP"; do
    launchctl bootout "gui/$(id -u)/$(label_of "$s")" 2>/dev/null || true
    rm -f "$(plist_of "$s")"
    echo "Removed $(label_of "$s") from this machine."
  done
  echo "Locks are left for the runners' own stale-lock handling. Confirm with: $0 --status"
  if [ -n "$TRACKER_DATA_DIR" ]; then echo "The tracker's database and backups are left in $TRACKER_DATA_DIR."; fi
}

# plist_env [NAME VALUE]...: the environment block, PATH and HOME plus any
# extra pairs given.
plist_env() {
  echo "    <key>EnvironmentVariables</key>"
  echo "    <dict>"
  printf '        <key>%s</key>\n        <string>%s</string>\n' PATH "$LAUNCHD_PATH" HOME "$HOME" "$@"
  echo "    </dict>"
}

install() {
  # Before anything is written: a signed-out gh would install a relay that
  # fails the first merge Dane asks for (SP-181).
  gh_require_signed_in || exit 1
  if [ -f "$REPO/.git" ] && grep -q '^gitdir:.*worktrees' "$REPO/.git" 2>/dev/null; then
    echo "Refusing to install: $REPO is a worktree, and worktrees get deleted when their work ships. Run this from the main checkout." >&2
    exit 1
  fi
  mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs" "$LOG_DIR"
  for bin in npm node doppler claude git gh; do
    if ! (PATH="$LAUNCHD_PATH" command -v "$bin" >/dev/null); then
      echo "Cannot find $bin on launchd's PATH ($LAUNCHD_PATH) — the jobs would install and then fail on every pass." >&2
      exit 1
    fi
  done
  if tracker_configured && [ -z "$TRACKER_DATA_DIR" ]; then
    echo "Refusing to install: the project config names trackerPort but no trackerDataDir, so the tracker has nowhere to keep its database." >&2
    exit 1
  fi
  if [ "$(git -C "$REPO" rev-parse --abbrev-ref HEAD)" != "main" ]; then
    echo "WARNING: $REPO is not on main. The jobs will install, but they never pull" >&2
    echo "         anything but a clean main, so they will run this branch's code until" >&2
    echo "         the checkout is put back on main." >&2
  fi
  chmod +x "$REPO/scripts/loop_runner.sh" "$REPO/scripts/project_lane_runner.sh" "$REPO/scripts/run_with_time_limit.sh" "$REPO/scripts/run_relay.sh" "$REPO/scripts/rating_lane.sh" "$REPO/scripts/evolution_lane.sh"

  # The Evolution lane photographs each change in a headless browser, which
  # Playwright keeps in this user's cache, not in the repo. Without it every
  # pass failed and no change reached the Evolution row (2026-10-31 to 11-01,
  # 96 passes), so a machine cannot install without it.
  if [ ! -d "$REPO/node_modules/playwright" ]; then
    (cd "$REPO" && PATH="$LAUNCHD_PATH" npm ci)
  fi
  if ! (cd "$REPO" && PATH="$LAUNCHD_PATH" npx --no-install playwright install chromium-headless-shell); then
    echo "Could not install the headless browser the Evolution pictures need (npx playwright install chromium-headless-shell)." >&2
    exit 1
  fi
  echo "Headless browser for the Evolution pictures: installed."

  # Jobs that could not be loaded. Every job is still tried; the list decides
  # the exit code at the end.
  not_loaded=()

  # Trust this checkout in Claude's own settings before any lane starts, or
  # every headless pass ignores the project's .claude/settings.json allow list
  # until somebody opens Claude here by hand (SP-116). A failure is said and
  # fails the run at the end, but the lanes still install: they run, only
  # without that list.
  trust_failed=""
  PATH="$LAUNCHD_PATH" node "$REPO/scripts/lib/claudeTrust.mjs" ensure "$REPO" || trust_failed=yes

  # The kept-alive lanes: the runner script loops forever, launchd restarts it.
  for s in "${SKILLS[@]}"; do
    local_label="$(label_of "$s")"; local_plist="$(plist_of "$s")"
    local_llog="$HOME/Library/Logs/$local_label.launchd.log"
    cat > "$local_plist" <<PLIST_BODY
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$local_label</string>
    <key>ProgramArguments</key>
    <array>
        <string>$(runner_of "$s")</string>
        <string>$s</string>
        <string>$(interval_of "$s")</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$REPO</string>
    <key>KeepAlive</key>
    <true/>
    <key>RunAtLoad</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>300</integer>
$(plist_env $(limit_env "$s"))
    <key>StandardOutPath</key>
    <string>$local_llog</string>
    <key>StandardErrorPath</key>
    <string>$local_llog</string>
</dict>
</plist>
PLIST_BODY
    if reload_job "$local_label" "$local_plist"; then
      echo "Installed $local_label — kept alive from $REPO (every $(interval_of "$s")s$([ -n "$(limit_of "$s")" ] && echo ", each pass stopped after $(limit_of "$s")s"))."
    else
      not_loaded+=("$local_label")
    fi
  done

  # The relay: started on a short fixed tick with --tick, and run_relay.sh
  # runs a pass only when the wake time set on the Settings page is up
  # (SP-236), so changing it needs no plist rewrite. Its own output IS its
  # log, so the plist points stdout and stderr at the log the status reader
  # looks for; a tick that runs no pass writes nothing there.
  local_label="$(label_of "$RELAY")"; local_plist="$(plist_of "$RELAY")"; local_rlog="$(log_of "$RELAY")"
  cat > "$local_plist" <<PLIST_BODY
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$local_label</string>
    <key>ProgramArguments</key>
    <array>
        <string>$REPO/scripts/run_relay.sh</string>
        <string>--tick</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$REPO</string>
    <key>StartInterval</key>
    <integer>$(relay_tick)</integer>
    <key>RunAtLoad</key>
    <true/>
$(plist_env)
    <key>StandardOutPath</key>
    <string>$local_rlog</string>
    <key>StandardErrorPath</key>
    <string>$local_rlog</string>
</dict>
</plist>
PLIST_BODY
  if reload_job "$local_label" "$local_plist"; then
    echo "Installed $local_label — started every $(relay_tick)s from $REPO, a pass each time its wake time is up ($(interval_of "$RELAY")s unless the Settings page says otherwise), log $local_rlog."
  else
    not_loaded+=("$local_label")
  fi

  # WaveCenter's ai-rating lane: one pass per wake, on a timer. The pass
  # writes its own log (the one the status reader looks for); launchd's own
  # output goes beside the lanes' launchd logs.
  local_label="$(label_of "$RATING")"; local_plist="$(plist_of "$RATING")"
  local_llog="$HOME/Library/Logs/$local_label.launchd.log"
  cat > "$local_plist" <<PLIST_BODY
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$local_label</string>
    <key>ProgramArguments</key>
    <array>
        <string>$REPO/scripts/rating_lane.sh</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$REPO</string>
    <key>StartInterval</key>
    <integer>$(interval_of "$RATING")</integer>
    <key>RunAtLoad</key>
    <true/>
$(plist_env)
    <key>StandardOutPath</key>
    <string>$local_llog</string>
    <key>StandardErrorPath</key>
    <string>$local_llog</string>
</dict>
</plist>
PLIST_BODY
  if reload_job "$local_label" "$local_plist"; then
    echo "Installed $local_label — one pass every $(( $(interval_of "$RATING") / 60 )) minutes from $REPO, log $(log_of "$RATING")."
  else
    not_loaded+=("$local_label")
  fi

  # WaveCenter's Evolution lane: one pass per wake, on a timer, like the
  # ai-rating lane. The pass writes its own log; launchd's own output goes
  # beside the lanes' launchd logs.
  local_label="$(label_of "$EVOLUTION")"; local_plist="$(plist_of "$EVOLUTION")"
  local_llog="$HOME/Library/Logs/$local_label.launchd.log"
  cat > "$local_plist" <<PLIST_BODY
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$local_label</string>
    <key>ProgramArguments</key>
    <array>
        <string>$REPO/scripts/evolution_lane.sh</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$REPO</string>
    <key>StartInterval</key>
    <integer>$(interval_of "$EVOLUTION")</integer>
    <key>RunAtLoad</key>
    <true/>
$(plist_env)
    <key>StandardOutPath</key>
    <string>$local_llog</string>
    <key>StandardErrorPath</key>
    <string>$local_llog</string>
</dict>
</plist>
PLIST_BODY
  if reload_job "$local_label" "$local_plist"; then
    echo "Installed $local_label — one pass every $(( $(interval_of "$EVOLUTION") / 60 )) minutes from $REPO, log $(log_of "$EVOLUTION")."
  else
    not_loaded+=("$local_label")
  fi

  if tracker_configured; then install_tracker; else echo "Skipped the tracker: this project's config names no trackerPort."; fi
  echo
  status

  # One job failing to load does not stop the others from being tried, but the
  # run as a whole fails and says which (CLAUDE.md engineering rule 6).
  if [ "${#not_loaded[@]}" -gt 0 ]; then
    echo >&2
    echo "FAILED: ${#not_loaded[@]} job(s) are NOT loaded on this machine: ${not_loaded[*]}" >&2
    echo "        Run this installer again; if it fails the same way, check $0 --status." >&2
    exit 1
  fi
  if [ -n "$trust_failed" ]; then
    echo >&2
    echo "FAILED: $REPO is not marked trusted in Claude's settings (the FAILED: trust line above says why)." >&2
    echo "        The lanes are installed and run, but ignore .claude/settings.json's allow list until it is." >&2
    exit 1
  fi
}

case "${1:-}" in
  --uninstall|--remove) uninstall ;;
  --status)             status ;;
  ""|--install)         install ;;
  *) echo "usage: $0 [--install | --uninstall | --status]" >&2; exit 2 ;;
esac
