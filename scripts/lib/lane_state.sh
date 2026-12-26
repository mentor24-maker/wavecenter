# lane_state.sh (WC-390): is a live looping-lane runner asleep between passes,
# or working? A runner holds its lock for its whole life, so the lock alone
# cannot say. Sourced by scripts/install_loop_runner.sh; read-only, it starts,
# stops and deletes nothing.
#
# lane_state <runner pid> <log file>   prints exactly one line:
#   asleep <epoch>   asleep, next pass due at that time (epoch seconds)
#   asleep unknown   asleep, but the due time cannot be worked out
#   working          a pass is working (or has begun and waits on the sync lock)
#   unknown          cannot tell
#
# Two signs are used together, because each is wrong alone:
#  * the runner's only child process is `sleep`;
#  * the last log line is its `sleeping <n>s` line, written when it began to
#    sleep, so the due time is the log's modified time plus n.
# A runner waiting on the shared sync lock also has only a `sleep` child, but
# its sleeping line's time has passed, so that is working, not asleep. A log
# older than the runner (a restart) or missing cannot be trusted: cannot tell.

# The base names of a process's child commands, one per line.
# Tests replace this function.
lane_children() {
  ps -axo ppid=,comm= 2>/dev/null | awk -v p="$1" '$1 == p { n = split($2, a, "/"); print a[n] }'
}

# The current time in epoch seconds. LANE_NOW overrides it for the tests.
lane_now() { echo "${LANE_NOW:-$(date +%s)}"; }

# The log's modified time in epoch seconds, or nothing.
# GNU stat (-c) first: on Linux, `stat -f` means something else and succeeds.
lane_mtime() {
  local m
  for m in "$(stat -c %Y "$1" 2>/dev/null || true)" "$(stat -f %m "$1" 2>/dev/null || true)"; do
    case "$m" in ''|*[!0-9]*) ;; *) echo "$m"; return 0 ;; esac
  done
}

# How long the runner has been alive, in seconds, or nothing. LANE_RUNNER_AGE
# overrides it for the tests. ps's etime is [[dd-]hh:]mm:ss, on macOS and Linux.
lane_runner_age() {
  if [ -n "${LANE_RUNNER_AGE:-}" ]; then echo "$LANE_RUNNER_AGE"; return 0; fi
  ps -o etime= -p "$1" 2>/dev/null | awk '{
    t = $1; d = 0; if (index(t, "-")) { split(t, a, "-"); d = a[1]; t = a[2] }
    n = split(t, b, ":"); s = 0
    for (i = 1; i <= n; i++) s = s * 60 + b[i]
    print d * 86400 + s }'
}

lane_state() {
  local pid="$1" log="$2" tries=0 kids=""
  case "$pid" in ''|*[!0-9]*) echo unknown; return 0 ;; esac
  # Between 5-second sleep steps the runner has no child for an instant: look
  # again before deciding.
  while [ "$tries" -lt 4 ]; do
    kids="$(lane_children "$pid" || true)"
    [ -n "$kids" ] && break
    tries=$((tries + 1)); sleep "${LANE_RETRY_DELAY:-0.3}"
  done
  [ -n "$kids" ] || { echo unknown; return 0; }
  if [ "$(printf '%s\n' "$kids" | grep -cv '^sleep$' || true)" -gt 0 ]; then
    echo working; return 0
  fi
  # Only `sleep` children. Now the log.
  local last="" secs="" mtime="" now age
  if [ -r "$log" ]; then last="$(tail -n 1 "$log" 2>/dev/null || true)"; fi
  case "$last" in
    *"] "*" sleeping "*"s before the next /"*)
      secs="$(printf '%s' "$last" | sed -n 's/.* sleeping \([0-9][0-9]*\)s before the next.*/\1/p')"
      mtime="$(lane_mtime "$log")"
      if [ -z "$secs" ] || [ -z "$mtime" ]; then echo "asleep unknown"; return 0; fi
      now="$(lane_now)"
      # The sleeping line must be this runner's own: a runner restarted a moment
      # ago has written nothing yet, and the line is the old runner's.
      age="$(lane_runner_age "$pid" || true)"
      case "$age" in ''|*[!0-9]*) echo unknown; return 0 ;; esac
      if [ "$mtime" -lt $((now - age - 1)) ]; then echo unknown; return 0; fi
      # Once the due time has passed the lane is not asleep. A few seconds over
      # may only be a 5-second step running long: cannot tell. After that the
      # pass has begun and waits on the sync lock.
      if [ "$now" -gt $((mtime + secs + 10)) ]; then echo working; return 0; fi
      if [ "$now" -ge $((mtime + secs)) ]; then echo unknown; return 0; fi
      echo "asleep $((mtime + secs))" ;;
    "") echo unknown ;;   # a sleep child, but no log line to date it by: a new runner looks the same
    *)  echo working ;;            # a pass began after the last sleeping line
  esac
}
