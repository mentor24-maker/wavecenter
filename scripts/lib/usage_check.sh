# The usage check (WC-371), sourced by scripts/loop_runner.sh and
# scripts/project_lane_runner.sh. Before a pass starts Claude, ask
# scripts/lib/usageCheck.mjs whether the Claude account this pass signs in with
# is at or over the Stop at Usage cutoff.
#
# Only runs when the project config's usageLimitSleep is true; with it missing
# or false, run_usage_check does nothing and says nothing, so the runner behaves
# exactly as it did before.
#
# Needs REPO set by the caller, and CLAUDE_TOKEN / LANE_DOPPLER_TOKEN already
# read (the same variables the pass itself uses). The tokens go into the one
# subshell that runs the check, in its environment, never on a command line and
# never in the output: the check prints one line of its own words.
#
# Sets USAGE_VERDICT (over | under | unknown | off), USAGE_SECONDS (how long to
# sleep, when over) and USAGE_LINE (the sentence for the log). Run in this
# shell, never in $( ).

run_usage_check() {
  USAGE_VERDICT=off
  USAGE_SECONDS=0
  USAGE_LINE=""
  local enabled said code
  enabled="$(cd "$REPO" && node "$REPO/scripts/project_config.mjs" usageLimitSleep 2>/dev/null)"
  [ "$enabled" = "true" ] || return 0
  said="$(
    if [ -n "${CLAUDE_TOKEN:-}" ]; then export CLAUDE_CODE_OAUTH_TOKEN="$CLAUDE_TOKEN"; fi
    if [ -n "${LANE_DOPPLER_TOKEN:-}" ]; then export DOPPLER_TOKEN="$LANE_DOPPLER_TOKEN"; fi
    CLAUDE_BIN="${CLAUDE_BIN:-}" node "$REPO/scripts/lib/usageCheck.mjs" 2>/dev/null | head -n 1
  )"
  code=$?
  case "$said" in
    "over "*|"under "*|"unknown "*)
      USAGE_VERDICT="${said%% *}"
      said="${said#* }"
      USAGE_SECONDS="${said%% *}"
      USAGE_LINE="${said#* }"
      case "$USAGE_SECONDS" in ""|*[!0-9]*) USAGE_VERDICT=unknown; USAGE_SECONDS=0; USAGE_LINE="the usage check gave an answer that could not be read, so the pass runs as before" ;; esac
      ;;
    *) USAGE_VERDICT=unknown; USAGE_SECONDS=0; USAGE_LINE="the usage check gave no answer (exit $code), so the pass runs as before" ;;
  esac
  return 0
}
