# Which Claude account a pass signs in to (WC-374), sourced by
# scripts/loop_runner.sh and scripts/project_lane_runner.sh after
# claude_token.sh and usage_check.sh. Written for WaveCenter.
#
# Accounts are the secrets named CLAUDE_CODE_OAUTH_TOKEN_<ACCOUNT> in the
# project's Doppler config; CLAUDE_ACCOUNT names the one to use first (a name,
# not a secret), the rest follow by name. Before a pass the first account not
# marked out is checked with the usage check (WC-371); over, it is marked out
# until its reset in the shared record and the next is tried. With every
# account out, the pass is skipped and the lane sleeps until the earliest
# reset. With no account stored, or none readable, the pass behaves as before
# (CLAUDE_CODE_OAUTH_TOKEN, then the machine's own sign-in).
#
# Needs REPO, SLUG, LOG_DIR and LOG set, and claude_token.sh and usage_check.sh
# sourced. The record, `$LOG_DIR/$SLUG-claude-accounts-out`, holds names and
# reset times only. A token lives only in CLAUDE_TOKEN (never exported, never
# printed, never on a command line).

ACCOUNTS_OUT="${ACCOUNTS_OUT:-$LOG_DIR/$SLUG-claude-accounts-out}"

# Run a command with the lane's own Doppler token when there is one.
_with_lane_doppler() {
  if [ -n "${LANE_DOPPLER_TOKEN:-}" ]; then DOPPLER_TOKEN="$LANE_DOPPLER_TOKEN" "$@"; else "$@"; fi
}

# The secret NAMES (never values) in this project's config, one per line.
_stored_secret_names() {
  [ -n "$DOPPLER_BIN" ] && [ -x "$DOPPLER_BIN" ] && [ -n "$TOKEN_PROJECT" ] && [ -n "$TOKEN_CONFIG" ] || return 0
  _with_lane_doppler "$DOPPLER_BIN" secrets --only-names --json --project "$TOKEN_PROJECT" --config "$TOKEN_CONFIG" 2>/dev/null \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(Object.keys(JSON.parse(s)).join("\n"))}catch{}})' 2>/dev/null
}

_first_account() {
  [ -n "$DOPPLER_BIN" ] && [ -x "$DOPPLER_BIN" ] && [ -n "$TOKEN_PROJECT" ] && [ -n "$TOKEN_CONFIG" ] || return 0
  _with_lane_doppler "$DOPPLER_BIN" secrets get CLAUDE_ACCOUNT --plain --project "$TOKEN_PROJECT" --config "$TOKEN_CONFIG" 2>/dev/null | head -n 1
}

# Tests pin the clock with CLAUDE_ACCOUNTS_NOW (an epoch); unset on the Mini,
# where the real clock is right. Prints `--now <epoch>` when pinned, else nothing.
_pinned_now() {
  case "${CLAUDE_ACCOUNTS_NOW:-}" in ''|*[!0-9]*) ;; *) printf '%s' "--now $CLAUDE_ACCOUNTS_NOW" ;; esac
}

# Marks an account out until an epoch (as a whole, or with $3 a model family,
# for that model only); a failure is logged, never fatal.
mark_claude_account_out() {
  node "$REPO/scripts/lib/claudeAccounts.mjs" mark --record "$ACCOUNTS_OUT" --account "$1" --until "$2" ${3:+--model "$3"} $(_pinned_now) 2>/dev/null \
    || echo "[loop-runner] $(date "+%H:%M:%S") could not write the Claude accounts record $ACCOUNTS_OUT" >> "$LOG"
}

# The model this pass will run on (WC-377), as a family (opus, sonnet, haiku,
# fable, or `unknown`), before an account is chosen: a model's own limit holds
# an account back for that model only. PASS_MODEL is what loop_runner.sh read
# from Settings (`default` or an id); a runner that sets none (the project
# lanes) runs on Claude's default, read from the Claude settings files.
# Sets PASS_MODEL_FAMILY and logs the one line WC-378 looks for.
_pass_model_family() {
  local said family how
  said="$(node "$REPO/scripts/lib/claudeAccounts.mjs" model-family --model "${PASS_MODEL:-default}" --project "$REPO" 2>/dev/null)"
  family="${said%% *}"
  case "$family" in opus|sonnet|haiku|fable|unknown) ;; *) family=unknown; said="unknown default" ;; esac
  PASS_MODEL_FAMILY="$family"
  case "$said" in *" set") how="set in Settings" ;; *) how="Claude's default" ;; esac
  echo "[loop-runner] $(date "+%H:%M:%S") model for this pass: $family ($how)" >> "$LOG"
}

# Sets CLAUDE_TOKEN / CLAUDE_TOKEN_KEY / TOKEN_LINE (as read_claude_token does),
# USAGE_VERDICT / USAGE_SECONDS / USAGE_LINE (as run_usage_check does), and
# CLAUDE_ACCOUNT_USED (the account name, empty when none). When every account
# is out, USAGE_VERDICT is over and USAGE_LINE says so. Run in this shell.
select_claude_account() {
  CLAUDE_ACCOUNT_USED=""
  CLAUDE_ACCOUNT_LABEL=""
  CLAUDE_TOKEN_KEY=CLAUDE_CODE_OAUTH_TOKEN
  local names first plan_line acct tried_over=0 cutoff="" earliest
  PASS_MODEL_FAMILY=""
  _pass_model_family
  names="$(_stored_secret_names)"
  first="$(_first_account)"
  if [ -n "$names" ]; then
    plan_line="$(printf '%s\n' "$names" | node "$REPO/scripts/lib/claudeAccounts.mjs" plan --record "$ACCOUNTS_OUT" --first "$first" --model "$PASS_MODEL_FAMILY" $(_pinned_now) 2>/dev/null)"
    case "$plan_line" in
      "try "*)
        for acct in ${plan_line#try }; do
          CLAUDE_TOKEN_KEY="CLAUDE_CODE_OAUTH_TOKEN_$acct"
          CLAUDE_ACCOUNT_LABEL="$acct"
          _with_lane_doppler read_claude_token
          [ -n "$CLAUDE_TOKEN" ] || { echo "[loop-runner] $(date "+%H:%M:%S") account $acct skipped: $TOKEN_LINE" >> "$LOG"; continue; }
          run_usage_check
          if [ "$USAGE_VERDICT" != "off" ]; then
            echo "[loop-runner] $(date "+%H:%M:%S") usage check (account $acct): $USAGE_LINE" >> "$LOG"
          fi
          if [ "$USAGE_VERDICT" = "over" ]; then
            tried_over=1
            case "$USAGE_LINE" in *"% cutoff"*) cutoff="$(printf '%s' "$USAGE_LINE" | sed -n 's/.*over the \([0-9]*\)% cutoff.*/\1/p')" ;; esac
            mark_claude_account_out "$acct" "$(( $(date +%s) + USAGE_SECONDS ))"
            CLAUDE_TOKEN=""
            continue
          fi
          CLAUDE_ACCOUNT_USED="$acct"
          return 0
        done
        ;;
      "sleep "*)
        # Every account is in the record. Never sleep on the record alone: the
        # Settings cutoff or the check itself may have changed since. Ask once, of
        # the account whose reset is earliest; only a check that still says over sleeps.
        earliest="$(printf '%s\n' "$names" | node "$REPO/scripts/lib/claudeAccounts.mjs" earliest --record "$ACCOUNTS_OUT" --first "$first" --model "$PASS_MODEL_FAMILY" $(_pinned_now) 2>/dev/null)"
        if [ -n "$earliest" ]; then
          CLAUDE_TOKEN_KEY="CLAUDE_CODE_OAUTH_TOKEN_$earliest"
          CLAUDE_ACCOUNT_LABEL="$earliest"
          _with_lane_doppler read_claude_token
          if [ -n "$CLAUDE_TOKEN" ]; then
            run_usage_check
            if [ "$USAGE_VERDICT" != "off" ]; then
              echo "[loop-runner] $(date "+%H:%M:%S") usage check (account $earliest): $USAGE_LINE" >> "$LOG"
            fi
            if [ "$USAGE_VERDICT" = "over" ]; then
              case "$USAGE_LINE" in *"% cutoff"*) cutoff="$(printf '%s' "$USAGE_LINE" | sed -n 's/.*over the \([0-9]*\)% cutoff.*/\1/p')" ;; esac
              mark_claude_account_out "$earliest" "$(( $(date +%s) + USAGE_SECONDS ))"
              CLAUDE_TOKEN=""
              tried_over=1
            else
              # Not over (under, off or unknown): the whole-account entry was stale. Use it.
              # Only that entry goes: the check says nothing about a model's own limit.
              node "$REPO/scripts/lib/claudeAccounts.mjs" unmark --record "$ACCOUNTS_OUT" --account "$earliest" $(_pinned_now) 2>/dev/null \
                || echo "[loop-runner] $(date "+%H:%M:%S") could not update the Claude accounts record $ACCOUNTS_OUT" >> "$LOG"
              CLAUDE_ACCOUNT_USED="$earliest"
              return 0
            fi
          fi
        fi
        ;;
    esac
    # Nothing was chosen. Every account out (from this pass's checks or the record)
    # is a sleep until the earliest reset; accounts that merely could not be read
    # fall through to today's behaviour.
    if [ "$tried_over" = 1 ] || [ "${plan_line%% *}" = "sleep" ]; then
      plan_line="$(printf '%s\n' "$names" | node "$REPO/scripts/lib/claudeAccounts.mjs" plan --record "$ACCOUNTS_OUT" --first "$first" --model "$PASS_MODEL_FAMILY" ${cutoff:+--cutoff "$cutoff"} $(_pinned_now) 2>/dev/null)"
      case "$plan_line" in
        "sleep "*)
          plan_line="${plan_line#sleep }"
          USAGE_VERDICT=over
          USAGE_SECONDS="${plan_line%% *}"
          USAGE_LINE="${plan_line#* }"
          CLAUDE_TOKEN=""
          return 0
          ;;
      esac
    fi
  fi
  # No account stored, or none usable: today's behaviour.
  CLAUDE_TOKEN_KEY=CLAUDE_CODE_OAUTH_TOKEN
  CLAUDE_ACCOUNT_LABEL=""
  _with_lane_doppler read_claude_token
  run_usage_check
  if [ "$USAGE_VERDICT" != "off" ]; then
    echo "[loop-runner] $(date "+%H:%M:%S") usage check: $USAGE_LINE" >> "$LOG"
  fi
  return 0
}

# After a pass: Claude's own usage limit closing it marks that account out
# until the reset its message names ("resets 5pm (America/Denver)" or the epoch
# after `limit reached|`), or for an hour when it names none (the next check
# then dates it exactly). Only a line that STARTS with Claude's wording counts,
# so a report quoting one does not. $1 = the pass's output (a file).
mark_account_if_limit_closed() {
  [ -n "${CLAUDE_ACCOUNT_USED:-}" ] || return 0
  local until now_args=() info scope when model_name
  # Tests pin the clock with CLAUDE_ACCOUNTS_NOW (an epoch); unset on the Mini.
  case "${CLAUDE_ACCOUNTS_NOW:-}" in ''|*[!0-9]*) ;; *) now_args=(--now "$CLAUDE_ACCOUNTS_NOW") ;; esac
  info="$(tail -20 "$1" | node "$REPO/scripts/lib/claudeAccounts.mjs" limit-info ${now_args[@]+"${now_args[@]}"} 2>/dev/null)"
  [ -n "$info" ] || return 0
  scope="${info%% *}"
  when="${info#* }"
  # The reset it names has only just passed: the limit is already lifted.
  [ "$when" = "reset" ] && return 0
  until="$when"
  case "$until" in *[!0-9]*) until="$(( ${CLAUDE_ACCOUNTS_NOW:-$(date +%s)} + 3600 ))" ;; esac
  if [ "$scope" = "account" ]; then
    mark_claude_account_out "$CLAUDE_ACCOUNT_USED" "$until"
    echo "[loop-runner] $(date "+%H:%M:%S") Claude's own usage limit closed this pass; account $CLAUDE_ACCOUNT_USED is out until $(node "$REPO/scripts/lib/claudeAccounts.mjs" mountain-time --at "$until" ${now_args[@]+"${now_args[@]}"} 2>/dev/null || echo "$until")" >> "$LOG"
    return 0
  fi
  # A model's own limit (WC-377): that account is held back for that model only.
  # A pass whose model could not be told (`unknown`) holds back `unknown` passes too.
  mark_claude_account_out "$CLAUDE_ACCOUNT_USED" "$until" "$scope"
  [ "${PASS_MODEL_FAMILY:-}" = "unknown" ] && mark_claude_account_out "$CLAUDE_ACCOUNT_USED" "$until" unknown
  model_name="$(printf '%s' "$scope" | awk '{print toupper(substr($0,1,1)) substr($0,2)}')"
  echo "[loop-runner] $(date "+%H:%M:%S") Claude's own $model_name limit closed this pass; account $CLAUDE_ACCOUNT_USED is out for $model_name until $(node "$REPO/scripts/lib/claudeAccounts.mjs" mountain-time --at "$until" ${now_args[@]+"${now_args[@]}"} 2>/dev/null || echo "$until")" >> "$LOG"
}
