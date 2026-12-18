# The lanes' own Doppler token, sourced by scripts/loop_runner.sh,
# scripts/project_lane_runner.sh and scripts/run_relay.sh (WC-358).
#
# The machine's own Doppler login can read every project. A lane pass only
# needs wavecenter/dev, so the project config names a file
# (dopplerLaneTokenFile) holding a Doppler service token that reads that
# config and nothing else. Each pass reads the file and hands the value to its
# own process as DOPPLER_TOKEN, so every Doppler read inside the pass (the
# door, the Claude sign-in read) uses it.
#
# The value lives in a shell variable that is never exported here, printed or
# put on a command line; the caller exports it inside the pass's own subshell.
# A setting that is empty, or a file that is missing, unreadable or empty,
# leaves the pass on the machine's own Doppler login, said in one plain line;
# it never stops the pass.
#
# read_lane_doppler_token [path]
#   With a path (the tests do this), reads that file. With none, asks the
#   project config for dopplerLaneTokenFile (needs REPO set by the caller).
#   Sets LANE_DOPPLER_TOKEN (empty when there is none to use) and
#   LANE_DOPPLER_LINE, the one log line. Run in this shell, never in $( ).

read_lane_doppler_token() {
  LANE_DOPPLER_TOKEN=""
  local file got fallback="this pass runs on this machine's own Doppler login"
  if [ "$#" -ge 1 ]; then
    file="$1"
  else
    file="$(cd "$REPO" && node "$REPO/scripts/project_config.mjs" dopplerLaneTokenFile 2>/dev/null)" || {
      LANE_DOPPLER_LINE="the project config could not be read for dopplerLaneTokenFile; $fallback"
      return 0
    }
  fi
  if [ -z "$file" ]; then
    LANE_DOPPLER_LINE="the project config sets no dopplerLaneTokenFile; $fallback"
    return 0
  fi
  if [ ! -e "$file" ]; then
    LANE_DOPPLER_LINE="the lanes' Doppler token file $file does not exist; $fallback"
    return 0
  fi
  if [ ! -r "$file" ] || [ ! -f "$file" ]; then
    LANE_DOPPLER_LINE="the lanes' Doppler token file $file cannot be read; $fallback"
    return 0
  fi
  got="$(tr -d '[:space:]' < "$file" 2>/dev/null)"
  if [ -z "$got" ]; then
    LANE_DOPPLER_LINE="the lanes' Doppler token file $file is empty; $fallback"
    return 0
  fi
  LANE_DOPPLER_TOKEN="$got"
  LANE_DOPPLER_LINE="this pass uses the lanes' own Doppler token ($file)"
  got=""
}
