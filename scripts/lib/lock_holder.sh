# Shared lock handling for WaveCenter's lane scripts (loop_runner.sh,
# project_lane_runner.sh, run_relay.sh). Sourced, never run.
#
# Why it exists (WC-357): the scripts used to call a lock "held" whenever
# `kill -0 <pid>` worked. After a restart the pid the lock names can belong
# to any other program, so the lane refused to start, every pass, forever.
# Here a lock is held only when its pid is alive AND that process is this
# kind of runner: its command line matches a pattern the lock recorded.
#
# A lock is a directory:  <lock>/pid    the holder's pid
#                         <lock>/match  an extended regex its command line must match

# The runners' own command lines, for a lock written before `match` existed
# and for the shared sync lock (any lane may hold that one).
LOCK_ANY_RUNNER='(loop_runner|project_lane_runner|run_relay)\.sh'

# lock_pid_is_runner <pid> <ere>: pid is alive and its command line matches.
lock_pid_is_runner() {
  local pid="$1" match="$2" cmd
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  cmd="$(ps -o command= -p "$pid" 2>/dev/null || true)"
  [ -n "$cmd" ] || return 1
  printf '%s\n' "$cmd" | grep -Eq -- "$match"
}

# lock_is_held <lockdir>: 0 when a live runner of the kind the lock recorded holds it.
lock_is_held() {
  local dir="$1" pid match
  pid="$(cat "$dir/pid" 2>/dev/null || true)"
  match="$(cat "$dir/match" 2>/dev/null || true)"
  [ -n "$match" ] || match="$LOCK_ANY_RUNNER"
  lock_pid_is_runner "$pid" "$match"
}

# lock_why_stale <lockdir>: one plain phrase for the log.
lock_why_stale() {
  local pid
  pid="$(cat "$1/pid" 2>/dev/null || true)"
  if [ -z "$pid" ]; then echo "no pid was recorded"
  elif kill -0 "$pid" 2>/dev/null; then echo "pid $pid is now some other program"
  else echo "pid $pid is gone"
  fi
}

# lock_acquire <lockdir> <ere> [logfile]
# Takes the lock for this process ($$) and records the pid and <ere> (what a
# runner's command line looks like). Returns:
#   0  taken (a stale one is cleared first, with one line in the log)
#   1  held by a live runner: its pid is in LOCK_HOLDER_PID
#   2  could not be taken
# Two runners finding the same stale lock at once: the takeover itself runs
# under `<lockdir>.takeover` (a mkdir, so only one gets in), and the staleness
# is judged again inside it, so the second runner finds the first one's fresh
# lock and returns 1 instead of deleting it.
lock_acquire() {
  local dir="$1" match="$2" log="${3:-}" tries=0 why
  LOCK_HOLDER_PID=""
  while [ "$tries" -lt 50 ]; do
    tries=$((tries + 1))
    if mkdir "$dir" 2>/dev/null; then
      echo "$$" > "$dir/pid"; printf '%s\n' "$match" > "$dir/match"
      return 0
    fi
    if lock_is_held "$dir"; then
      LOCK_HOLDER_PID="$(cat "$dir/pid" 2>/dev/null || true)"
      return 1
    fi
    if mkdir "$dir.takeover" 2>/dev/null; then
      # Inside the takeover: judge again (another runner may have just taken it).
      if [ -d "$dir" ] && ! lock_is_held "$dir"; then
        why="$(lock_why_stale "$dir")"
        echo "[lock] found a STALE lock ($dir: $why): clearing it and taking over."
        [ -n "$log" ] && echo "[lock] found a STALE lock ($dir: $why): clearing it and taking over." >> "$log"
        rm -rf "$dir"
      fi
      if mkdir "$dir" 2>/dev/null; then
        echo "$$" > "$dir/pid"; printf '%s\n' "$match" > "$dir/match"
        rmdir "$dir.takeover" 2>/dev/null
        return 0
      fi
      rmdir "$dir.takeover" 2>/dev/null
    else
      # Someone else is mid-takeover. A takeover that died holding its own
      # lock (older than a minute) is cleared.
      if [ -n "$(find "$dir.takeover" -maxdepth 0 -mmin +1 2>/dev/null)" ]; then rmdir "$dir.takeover" 2>/dev/null; fi
      sleep 0.2
    fi
  done
  return 2
}

# lock_acquire_waiting <lockdir> <max-wait-seconds>: the lanes' shared sync
# lock, waited for in 5-second steps, a stale one cleared as above.
lock_acquire_waiting() {
  local dir="$1" max="$2" waited=0 rc
  while :; do
    lock_acquire "$dir" "$LOCK_ANY_RUNNER" && return 0
    rc=$?
    [ "$rc" -eq 2 ] && return 1
    [ "$waited" -ge "$max" ] && return 1
    sleep 5; waited=$((waited + 5))
  done
}
