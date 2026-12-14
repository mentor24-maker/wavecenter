/**
 * WaveCenter's own merge lane: `relay [--dry-run]`.
 *
 * WHY (Dane on WC-278, 11/28, choosing A): WaveCenter writes its own merge
 * lane, through the tracker's API like the rest of its door, never a copy
 * of Spirality's code (Dane on WC-269). The first slice (WC-290) read and
 * decided but wrote nothing; this one (WC-291) carries out the decisions:
 * the pre-merge step from the exact commit about to merge, the squash
 * merge through `gh`, the ticket moved on, How It Ended `done`, and the
 * merge recorded on the ticket, every write read back. `--dry-run` still
 * writes nothing. Since WC-294 the relay schedule (`scripts/run_relay.sh`)
 * runs this lane, not the old relay; switching back is that script's one
 * word, `wavecenter` back to `clickup`.
 *
 * For every `Ready to launch` and `Needs your input` ticket it prints one
 * line, tab separated, the shape the old relay's log has:
 *
 *   <id>  <status>  <outcome>  <why> "<name>"
 *
 * What a real pass prints (WC-291), as the old relay does:
 *   merged               the pre-merge step passed, PR squash-merged and
 *                        read back as MERGED (read back even when gh
 *                        reported a failure), his word marked spent (and
 *                        any older standing merge word of his), the
 *                        merge note posted, the ticket moved (Live with
 *                        How It Ended done, or Queued for a next slice)
 *   refused              a gate failed (the pre-merge step included): one
 *                        note naming it, and a `refused:` marker under his
 *                        word, which stays unspent so the next pass merges
 *                        the moment the reason clears
 *   already-merged       his word stands and the PR was already merged:
 *                        moved, recorded, his word spent
 *   merged-elsewhere     no word of his, but its own PR merged under another
 *                        ticket's word or by hand: moved, recorded
 *   finished             this lane's own merge of the PR is already recorded
 *                        here, but its move failed then: moved now, How It
 *                        Ended done, no second note
 *   caught-up            the PR was behind main; GitHub brought it up to
 *                        date and the next pass decides
 *   skip                 the ticket moved, or his word stopped standing,
 *                        while the pre-merge step ran: nothing merged, and a
 *                        note says the step already ran
 *   main-moved           after each of merged, already-merged and
 *                        merged-elsewhere (WC-292): how many in-flight
 *                        tickets were told that main moved, each one's own
 *                        line before it, indented (`  main-moved<TAB>...`),
 *                        as the old relay's log has them (mainMoved.mjs)
 *   filed              his word met a conflict already said, and the
 *                        catch-up ticket filing missing until now was made
 *   stalled              a conflict hand-off already said whose catch-up
 *                        ticket has sat a day (or was never filed): listed
 *                        again at the end of the pass
 *   (and nothing, refused-quiet, waiting, skip, stale-merged, unchecked,
 *   as below).
 *
 * His other words (WC-293, the rules in handBack.mjs):
 *   handed-back          Needs your input: his answer to the newest question
 *                        card moved the ticket to Queued, Rework or Live by
 *                        the contract's table, read back, and his answer
 *                        marked spent (`[bus-relay-handback-done]`)
 *   closed               Ready to launch: his close word, its work merged:
 *                        Live, How It Ended done, his word marked spent
 *   close-refused        his close word, but its work is not merged: said
 *                        once under his word, which stays good
 *   close-refused-quiet  the same reason an earlier pass already said
 *   waiting / held / no-card / handled   Needs your input, nothing moves:
 *                        no answer newer than the card / a HELD BY HAND note
 *                        / no question card at all / his answer already
 *                        acted on (the ticket was parked again by hand)
 *   would-hand-back, would-close, would-refuse-close   the same, dry run
 *
 * A conflicting PR (WC-306, scripts/door/conflicts.mjs): under his word, a
 * PR GitHub reads as CONFLICTING or DIRTY gets one Queued catch-up ticket in
 * WaveCenter's queue, recorded on the waiting ticket with a `CONFLICT TICKET
 * FILED:` line, never a second while one a loop still works is on file, and
 * a new one once the one on file is finished and main moved again. After
 * each merge this lane makes (a real pass only), every other Ready to launch
 * PR is checked against the new main with `git merge-tree` (in memory,
 * nothing checked out or pushed):
 *   catch-up-locally     git merges it cleanly; his word catches it up
 *   ahead-conflict       git finds a conflict: its catch-up ticket is filed
 *                        now, before his word
 *   ahead-unchecked      the check could not run (listed at the end, exit 1)
 *
 * The outcomes a dry run prints:
 *   nothing              no merge word of Dane's to act on
 *   would-merge          every gate holds
 *   would-refuse         his word stands but a gate fails (the gate named)
 *   would-file-catch-up  his word met a conflict and no catch-up ticket a
 *                        loop still works is on file: it would file one
 *   would-report-stalled a conflict hand-off already said, its catch-up
 *                        ticket a day old or never filed
 *   refused-quiet        the same refusal an earlier pass already wrote
 *   would-update-branch  the PR is behind main: the lane catches it up
 *                        first and decides on a later pass
 *   waiting              GitHub is still working (checks running, merge
 *                        state not computed)
 *   skip                 the ticket moved out of Ready to launch meanwhile
 *   would-finish-merged  its own PR is already merged (an earlier pass that
 *                        could not record it, a merge by hand, or another
 *                        ticket's merge): the lane would move it on and
 *                        record it, with or without a merge word
 *   stale-merged         his word stands, but the merged PR merged before the
 *                        newest PASS: an earlier round's, refused as before
 *                        (a real pass prints the refusal line instead)
 *   unchecked            something could not be read; listed again at the
 *                        end, and the exit is 1
 *
 * The gates, in order: the ticket is in Ready to launch; Dane's own comment
 * (his user id, not a loop's note) is one of `mergePhrases` and is not
 * already spent (a merged marker under it); the newest review verdict is a
 * PASS and his word is newer than it; a `PR opened:` line names a pull
 * request in this repository; GitHub reads that PR as open, not a draft,
 * conflict-free, green and current; and the ticket is still in Ready to
 * launch when it is read again just before the decision. A PR aimed at any
 * branch but main is refused before anything else, merged or not.
 *
 * Talks to the tracker only through scripts/door/tracker.mjs, and to GitHub
 * only through `gh`. Nothing here comes from the old copy of Spirality's code.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NEEDS_YOUR_INPUT, READY_TO_LAUNCH, byPriorityThenAge, statusOf } from './statuses.mjs';
import { isLoopComment, isMergeWord, newestFirst, recordedPullRequest, unescaped } from './waiting.mjs';
import { mountainTime } from './lanes.mjs';
import { setClass } from './tracker.mjs';
import { stamped } from './write.mjs';
import {
  KINDS, catchUpBody, catchUpName, cleanSentence, conflictSentence, filedNote, filingPlan, findFiledCatchUp,
  handOffNote, handOffReason, isWorked, mergeTreeArgs, readMergeTree, stallCheck, stalledHeadline, stalledLine, ticketAddress,
} from './conflicts.mjs';
import { runGit, tellMainMoved } from './mainMoved.mjs';
import {
  answerToCard, closePlan, closeRefusedText, displayOf, doneText, endingFor, failureText, handBackPlan, isCloseWord,
  latestCloseRefusal, repliesUnder, showsDone, showsFailure, unstuckPullRequest,
} from './handBack.mjs';

export const RELAY_COMMANDS = Object.freeze(['relay']);

export const RELAY_USAGE = '  relay [--dry-run]';

/** What `gh pr view` is asked for. */
export const PR_FIELDS = Object.freeze([
  'state', 'isDraft', 'mergeable', 'mergeStateStatus', 'statusCheckRollup',
  'url', 'headRefOid', 'number', 'headRefName', 'baseRefName', 'mergedAt',
  'reviewDecision',
]);

/** One decision line. */
export function relayLine(ticket, outcome, detail) {
  const name = ticket?.name ? ` "${ticket.name}"` : '';
  return `${ticket?.id ?? '?'}\t${ticket?.status || '?'}\t${outcome}\t${detail}${name}`;
}

// ── The merge lane's markers ───────────────────────────────────────────────
// The relay answers Dane's merge word with a reply under it:
//   [merge-on-comment] merged PR #261 at <time> — <time>      spent forever
//   [merge-on-comment] refused: <why> — <time>                 re-decided each pass
// (the format already on the live tickets). A refusal is re-decided on every
// pass, because its reason may have gone; it stays quiet only while the
// reason is the same one.

const MARKER_TAG = '[merge-on-comment]';
const LEGACY_HAND_OFF = /^conflict hand-off on PR #\d+$/i;

/**
 * The text without the `[machine]` line a loop's note ends with. Markdown
 * escapes are undone first, the way the rest of the door reads a comment:
 * the tracker can store `\[merge-on-comment\]` and `\[machine\]`.
 */
function withoutMachineLine(text) {
  const lines = unescaped(text).split('\n');
  while (lines.length && (!lines[lines.length - 1].trim() || lines[lines.length - 1].trim().startsWith('[machine]'))) lines.pop();
  return lines.join('\n').trim();
}

/** One reply read as a marker: `{ kind: 'spent' | 'refused', reason, at }`, or null. */
export function readMarker(text) {
  const raw = withoutMachineLine(text);
  if (!raw.startsWith(MARKER_TAG)) return null;
  let rest = raw.slice(MARKER_TAG.length).trim();
  let at = '';
  // The reason may hold an em-dash of its own, so the time is after the LAST one.
  const cut = rest.lastIndexOf(' — ');
  if (cut !== -1 && /^\d{4}-\d{2}-\d{2}T/.test(rest.slice(cut + 3).trim())) {
    at = rest.slice(cut + 3).trim();
    rest = rest.slice(0, cut).trim();
  }
  if (/^refused\s*:/i.test(rest)) return { kind: 'refused', reason: rest.replace(/^refused\s*:\s*/i, '').trim(), at };
  // An old conflict hand-off was written without "refused:", but promised
  // his word still stood, so it reads as a refusal.
  if (LEGACY_HAND_OFF.test(rest)) return { kind: 'refused', reason: rest, at };
  return { kind: 'spent', reason: rest, at };
}

/** The newest marker among one comment's replies, or null. */
export function newestMarker(replies) {
  for (const r of newestFirst(replies ?? [])) {
    const m = readMarker(r.body);
    if (m) return m;
  }
  return null;
}

// ── The tracker's side of the gates ────────────────────────────────────────

const REVIEW_VERDICT = /^\s*REVIEW\s*:?\s*(?:PASSED|SENT BACK)\b/im;
const REVIEW_PASSED = /^\s*REVIEW\s*:?\s*PASSED\b/im;
const timeOf = (c) => { const t = Date.parse(c?.createdAt ?? ''); return Number.isFinite(t) ? t : 0; };

/**
 * What Dane's word on this ticket authorizes, from the ticket alone.
 * `comments` is every comment the tracker gave, replies included.
 * Answers `{ act: 'nothing' | 'refuse' | 'merge', why, word?, prior?, pr? }`.
 */
const repliesIn = (all, id) => all.filter((c) => c && c.parent != null && String(c.parent) === String(id));

/**
 * Every merge word of the operator's on the ticket that still stands (no
 * spent marker under it), newest first. A word with only a refusal under it
 * still stands. `operatorId` must be named; the caller checks.
 */
export function standingMergeWords(comments, { operatorId, mergeWords = [], loopTags = [] }) {
  const all = (comments ?? []).filter(Boolean);
  // A comment with no author: Number(null) is 0, which would read a nameless
  // comment as his word.
  return newestFirst(all.filter((c) => c.parent == null)).filter((c) => c.author != null && String(c.author).trim() !== ''
    && Number(c.author) === Number(operatorId)
    && !isLoopComment(c.body, loopTags) && isMergeWord(c.body, mergeWords)
    && newestMarker(repliesIn(all, c.id))?.kind !== 'spent');
}

export function mergeWordDecision({ ticket, comments }, rules) {
  const status = statusOf(ticket);
  if (status !== READY_TO_LAUNCH) return { act: 'nothing', why: `status is "${ticket?.status}", not Ready to launch` };
  if (!Array.isArray(comments)) return { act: 'unreadable', why: 'the tracker gave the ticket without its comments, so whether Dane said merge is unknown' };
  const all = comments;
  const top = all.filter((c) => c && c.parent == null);
  const repliesTo = (id) => repliesIn(all, id);

  if (rules?.operatorId == null || String(rules.operatorId).trim() === '') return { act: 'unreadable', why: 'spirality.project.json names no operator, so whose word is a merge word is unknown' };
  const [word] = standingMergeWords(all, rules);
  if (!word) return { act: 'nothing', why: 'no unhandled merge command from the operator' };

  const marker = newestMarker(repliesTo(word.id));
  const prior = marker?.kind === 'refused' ? marker.reason : null;
  const priorAt = marker?.kind === 'refused' ? marker.at : null;
  const refuse = (why) => ({ act: 'refuse', why, word, prior, priorAt });

  const verdict = newestFirst(top).find((c) => REVIEW_VERDICT.test(String(c.body ?? '')));
  if (!verdict) return refuse('no review verdict on this ticket — loop-review has not passed it');
  if (!REVIEW_PASSED.test(String(verdict.body ?? ''))) return refuse('the most recent review verdict is not a PASS');
  const passedAt = timeOf(verdict);
  if (timeOf(word) < passedAt) return refuse('the merge command predates the current review verdict — it authorized an earlier round');
  const pr = recordedPullRequest(top);
  if (!pr) return refuse('no "PR opened:" comment on this ticket — nothing to merge');
  return { act: 'merge', why: `authorized by comment ${word.id}`, word, prior, priorAt, pr, passedAt };
}

// ── A PR that is already merged ────────────────────────────────────────────
// The #256 case: the ticket is in Ready to launch, but its own PR is already
// merged (an earlier pass merged it and could not record it, it was merged by
// hand on GitHub, or it went in under another ticket's merge). Nothing is
// left to merge; the lane moves the ticket on and records it.

/** A line this lane (or a lane before it) writes when it records PR #n's merge. */
function isMergeRecord(text, n) {
  const s = unescaped(text);
  return new RegExp(`^\\s*(?:Merged(?: by Lane \\w+| elsewhere)?: PR #${n} \\(|PR #${n} \\(\\S+\\) is already merged|CLOSED, WORK ALREADY LIVE: PR #${n} \\()`, 'm').test(s);
}

/**
 * The newest comment on the ticket that records PR #n's merge: a merge note
 * (top level) or this lane's spent marker under a merge word (a reply), so a
 * merge whose note failed still counts as recorded. Null when there is none.
 */
export function mergeRecordOf(comments, n) {
  return newestFirst((comments ?? []).filter(Boolean)).find((c) => (c.parent == null
    ? isMergeRecord(c.body, n)
    : (() => { const m = readMarker(c.body); return m?.kind === 'spent' && new RegExp(`^merged PR #${n}\\b`).test(m.reason); })())) ?? null;
}

/**
 * Was PR #n's merge recorded in an EARLIER round? True when a merge record
 * for it is on the ticket and a review verdict is newer than that record:
 * the ticket went back for its next slice and was reviewed again, so its
 * newest `PR opened:` line naming the old PR means the new PR was never
 * recorded, not that this round's work is live.
 */
export function mergedInEarlierRound(comments, n) {
  const record = mergeRecordOf(comments, n);
  if (!record) return false;
  const verdict = newestFirst((comments ?? []).filter((c) => c && c.parent == null)).find((c) => REVIEW_VERDICT.test(String(c.body ?? '')));
  return Boolean(verdict) && timeOf(verdict) > timeOf(record);
}

/** The "would finish" line for a merged PR, worded as the old relay's log has it. */
function finishLine(n, mergedAt, dest, withWord) {
  const said = withWord ? (mergedAt ? ` (at ${mergedAt})` : '') : ' with no merge word here';
  return `PR #${n} is already merged${said}; would move the ticket to "${dest.status}" because ${dest.why}, then record it and tell the tickets in flight that main moved`;
}

// ── GitHub's side of the gates ─────────────────────────────────────────────

const runStart = (c) => {
  const raw = c.startedAt ?? c.createdAt ?? c.completedAt;
  const t = Date.parse(String(raw ?? ''));
  return Number.isFinite(t) && t > 0 ? t : NaN;
};

/**
 * The PR's checks: `{ total, failed: [names], pending: [names] }`. A check
 * run again counts by its newest run; when the newest cannot be told, the
 * check counts as failed, never as green.
 */
export function checkSummary(rollup) {
  const groups = new Map();
  for (const c of (Array.isArray(rollup) ? rollup : []).filter(Boolean)) {
    const isStatus = c.__typename === 'StatusContext' || (!c.status && Boolean(c.state));
    const key = isStatus ? `status:${c.context || c.name || ''}` : `run:${c.workflowName || ''}:${c.name || ''}`;
    if (!groups.has(key)) groups.set(key, { isStatus, runs: [] });
    groups.get(key).runs.push(c);
  }
  const failed = [];
  const pending = [];
  for (const { isStatus, runs } of groups.values()) {
    const name = runs[0].name || runs[0].context || '(unnamed check)';
    let c = runs[0];
    if (runs.length > 1) {
      const times = runs.map(runStart);
      const newest = Math.max(...times);
      if (times.some(Number.isNaN) || times.filter((t) => t === newest).length > 1) {
        failed.push(`${name} (cannot tell which of its ${runs.length} runs is newest)`);
        continue;
      }
      c = runs[times.indexOf(newest)];
    }
    if (isStatus) {
      const s = String(c.state || '').toUpperCase();
      if (s === 'PENDING' || s === 'EXPECTED') pending.push(name);
      else if (s !== 'SUCCESS') failed.push(`${name} (${s || 'unknown'})`);
      continue;
    }
    if (String(c.status || '').toUpperCase() !== 'COMPLETED') { pending.push(name); continue; }
    const end = String(c.conclusion || '').toUpperCase();
    if (!['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(end)) failed.push(`${name} (${end || 'unknown'})`);
  }
  return { total: groups.size, failed, pending };
}

/**
 * The branch-protection rule GitHub is holding the merge on, only when it
 * named one: `reviewDecision` is the one rule `gh pr view` exposes. Null
 * otherwise (absent reads as "could not tell", never as "no rule").
 */
export function namedProtectionRule(pr) {
  const decision = String(pr?.reviewDecision || '').toUpperCase();
  if (decision === 'REVIEW_REQUIRED') return 'a required review has not been given';
  if (decision === 'CHANGES_REQUESTED') return 'a reviewer requested changes';
  return null;
}

/**
 * What GitHub's reading of the PR allows: `{ action, reason }`, action one
 * of 'merge', 'refuse', 'wait', 'update-branch', 'conflict'. The reasons
 * are word for word the old relay's, because an earlier pass's refusal marker
 * is compared with them to stay quiet.
 */
export function githubGate(pr) {
  const state = String(pr?.state || '').toUpperCase();
  if (state === 'MERGED') return { action: 'refuse', reason: 'the PR is already merged' };
  if (state !== 'OPEN') return { action: 'refuse', reason: `the PR is ${state || 'in an unknown state'}, not open` };
  if (pr.isDraft) return { action: 'refuse', reason: 'the PR is still a draft' };
  const mergeable = String(pr.mergeable || '').toUpperCase();
  const mergeState = String(pr.mergeStateStatus || '').toUpperCase();
  if (mergeable === 'CONFLICTING' || mergeState === 'DIRTY') {
    return { action: 'conflict', reason: `GitHub reports this branch as ${mergeable === 'CONFLICTING' ? 'CONFLICTING' : 'DIRTY'}, and this pass did not cross-check it against git — treated as a conflict because an unconfirmed conflict is still not something to merge` };
  }
  if (mergeable === 'UNKNOWN' || mergeState === 'UNKNOWN') {
    return { action: 'wait', reason: 'CANNOT TELL yet — GitHub is still computing whether the branch merges cleanly; the next pass asks again' };
  }
  const checks = checkSummary(pr.statusCheckRollup);
  if (checks.failed.length) return { action: 'refuse', reason: `checks are red: ${checks.failed.join(', ')}` };
  if (checks.pending.length) return { action: 'wait', reason: `checks still running: ${checks.pending.join(', ')}` };
  if (!checks.total) return { action: 'refuse', reason: 'the PR reports no checks at all — nothing verified this branch' };
  if (mergeState === 'BEHIND') return { action: 'update-branch', reason: 'the branch is behind main — this machine catches it up and the checks re-run' };
  if (mergeState === 'UNSTABLE') return { action: 'refuse', reason: 'CANNOT TELL — GitHub reports a check on this branch is not passing, but every check this gate can read is green, so it cannot name which one; read the PR\'s checks on GitHub' };
  if (mergeState === 'BLOCKED') {
    const rule = namedProtectionRule(pr);
    if (rule) return { action: 'refuse', reason: `GitHub is holding the merge because ${rule}` };
    return { action: 'refuse', reason: 'CANNOT TELL which rule — GitHub reports the merge is blocked while every check this gate can read is green, and it did not name the rule. It is not necessarily a missing review: a conflict GitHub has not finished recomputing reads exactly like this, so re-read the PR before acting on it' };
  }
  if (mergeState === 'DRAFT') return { action: 'refuse', reason: 'GitHub still reports the PR as a draft' };
  if (mergeState === 'CLEAN' || mergeState === 'HAS_HOOKS') return { action: 'merge', reason: `open, ${checks.total} check(s) green, no conflicts` };
  return { action: 'refuse', reason: `CANNOT TELL — GitHub reported a merge state this gate does not know how to read (${mergeState ? `mergeStateStatus "${mergeState}"` : 'no mergeStateStatus at all'}, mergeable "${mergeable || 'absent'}")` };
}

/** The only branch this lane merges into. */
export const MAIN_BRANCH = 'main';

/**
 * Null when the PR targets main; otherwise the refusal reason. A stacked PR
 * (one aimed at another branch) would otherwise run the pre-merge step
 * against live, squash into that other branch, and go Live with nothing on main.
 */
export function baseProblem(pr) {
  const base = String(pr?.baseRefName ?? '').trim();
  if (!base) return `GitHub did not say which branch the PR targets, so it is not known to go into ${MAIN_BRANCH}`;
  if (base !== MAIN_BRANCH) return `the PR targets "${base}", not ${MAIN_BRANCH}`;
  return null;
}

// ── Where the ticket goes after a merge ────────────────────────────────────

const NEXT_SLICE = /^[ \t]*(?:[-*]\s+)?(?:\*\*)?next slice(?:\*\*)?\s*:\s*(.*?)\s*$/im;
const NO_NEXT = new Set(['', 'none', 'done', 'no', 'n/a', '-']);

/** `{ status, why }`: Live, or Queued when the description's "Next slice:" line names more work. */
export function afterMerge(description) {
  const m = NEXT_SLICE.exec(String(description ?? ''));
  if (!m) return { status: 'Live', why: 'no "Next slice:" line in the description' };
  const rest = String(m[1] || '').replace(/\*\*/g, '').replace(/[.!]+$/, '').trim();
  if (NO_NEXT.has(rest.toLowerCase())) return { status: 'Live', why: `the description's "Next slice:" line says ${JSON.stringify(rest || 'nothing')}` };
  return { status: 'Queued', why: `the description says more remains — "Next slice: ${rest}"` };
}

/** A time for a note Dane reads: Mountain time, or the text as given when it cannot be read. Markers and log lines keep ISO. */
export function noteTime(iso) {
  return mountainTime(iso) ?? String(iso ?? '');
}

/** Is `b` the same pull request as `a` (owner, repository and number)? */
export function samePullRequest(a, b) {
  if (!a || !b) return false;
  return `${a.owner}/${a.repo}`.toLowerCase() === `${b.owner}/${b.repo}`.toLowerCase() && Number(a.number) === Number(b.number);
}

/** A command list as one shell-readable line. */
export function commandLine(command) {
  return (Array.isArray(command) ? command : [command]).filter((p) => p != null)
    .map((p) => (/^[\w./:=@%+-]+$/.test(String(p)) ? String(p) : `'${String(p).replace(/'/g, "'\\''")}'`)).join(' ');
}

/** `gh` itself: `{ ok, stdout, stderr }`. */
export function runGh(args) {
  const r = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return { ok: r.status === 0, stdout: r.stdout ?? '', stderr: r.stderr ?? (r.error ? String(r.error.message) : '') };
}

// ── The pre-merge step ─────────────────────────────────────────────────────
// WaveCenter's own step before every merge (`preMergeCommand`,
// scripts/pre_merge.mjs: account emails and the live database's migrations).
// It is told the exact commit about to merge, and the merge is pinned to that
// commit, so what merges is what the step checked. A step that fails merges
// nothing and is refused like any gate, his word left unspent.

/** How long the step may run before it counts as failed. */
export const PRE_MERGE_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * The folder the step runs in: the repository root. The config names the step
 * `scripts/pre_merge.mjs`, the path from the root, which is also where the
 * Mini's relay (Spirality's run_relay.sh) runs it, so both relays find the
 * same file from the same words. (Until WC-354 the config said
 * `../scripts/pre_merge.mjs`, which only resolved from `scripts/`.)
 */
export const PRE_MERGE_CWD = fileURLToPath(new URL('../..', import.meta.url));

/**
 * What the step is told about the merge. The variable names are the contract
 * scripts/pre_merge.mjs reads; every value goes over as text ('' when absent).
 */
export function stepEnvironment({ prNumber, prUrl, headSha, baseBranch, ticketId }) {
  const told = [
    ['LOOP_PR_NUMBER', prNumber],
    ['LOOP_PR_URL', prUrl],
    ['LOOP_HEAD_SHA', headSha],
    ['LOOP_BASE_BRANCH', baseBranch],
    ['LOOP_TICKET_ID', ticketId],
  ];
  return Object.fromEntries(told.map(([name, value]) => [name, value == null ? '' : `${value}`]));
}

/** How much of a command's output a note quotes. */
const NOTE_LINES = 10;
const NOTE_CHARS = 1500;

/**
 * The end of a command's output for a note: walking up from the bottom, the
 * last NOTE_LINES lines that have something on them (trailing spaces off),
 * cut to the last NOTE_CHARS characters with a line saying so.
 */
export function lastLines(text) {
  const lines = `${text ?? ''}`.split('\n');
  const picked = [];
  for (let i = lines.length - 1; i >= 0 && picked.length < NOTE_LINES; i -= 1) {
    const line = lines[i].trimEnd();
    if (line.trim() !== '') picked.unshift(line);
  }
  const joined = picked.join('\n');
  if (joined.length <= NOTE_CHARS) return joined;
  return `(earlier output cut)\n${joined.slice(joined.length - NOTE_CHARS)}`;
}

/** The step run for real: `spawnSync`'s answer (`{ status, signal, error, stdout, stderr }`). */
export function runPreMergeStep(command, env, timeoutMs) {
  return spawnSync(command[0], command.slice(1), {
    cwd: PRE_MERGE_CWD, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024,
  });
}

/**
 * How the step's process ended: `{ passed: true }` on a clean exit 0, else
 * `{ ran, how }`. `ran` is false only when it never started; a time-out or
 * too much output means it did run and may have changed something.
 * The `how` words are compared with older refusal markers, so they stay.
 */
function howTheStepEnded(result, timeoutMs) {
  const { status, signal, error } = result ?? {};
  if (error) {
    switch (error.code) {
      case 'ETIMEDOUT': return { ran: true, how: `timed out after ${Math.round(timeoutMs / 1000)} seconds` };
      case 'ENOBUFS': return { ran: true, how: 'printed more output than the relay keeps (ENOBUFS); it did run' };
      default: return { ran: false, how: `could not be started (${error.code || error.message})` };
    }
  }
  if (signal) return { ran: true, how: `was stopped by ${signal}` };
  if (status === 0) return { passed: true };
  return { ran: true, how: status == null ? 'ended without an exit code' : `exited ${status}` };
}

/**
 * Read what the step did: `{ ok: true, tail }`, or `{ ok: false, why, detail }`.
 * `why` names the command and how it ended, never its output: it is also the
 * refusal marker the next pass compares, and output with a time in it would
 * read as news every pass. The output goes in `detail`, the note's text.
 */
export function readStepResult(command, result, timeoutMs = PRE_MERGE_TIMEOUT_MS) {
  const output = [result?.stdout, result?.stderr].filter(Boolean).join('\n');
  const tail = lastLines(output);
  const ended = howTheStepEnded(result, timeoutMs);
  if (ended.passed) return { ok: true, tail };
  const paragraphs = ['WaveCenter runs its own step before every merge, and it did not pass, so nothing was merged.'];
  if (ended.ran) paragraphs.push('The step itself did run, so it may have changed something of its own before it failed; "nothing was merged" means GitHub and this ticket only.');
  paragraphs.push(tail ? `Its last lines of output:\n\`\`\`\n${tail}\n\`\`\`` : 'It printed nothing.');
  return { ok: false, why: `the project's pre-merge step (\`${commandLine(command)}\`) ${ended.how}`, detail: paragraphs.join('\n\n') };
}

/** What `gh` printed on a failure, trimmed for a note (never for a once-only reason). */
export function ghSaid(result) {
  return lastLines(result?.stderr || result?.stdout || '');
}

/**
 * The configured step: `{ command }` (null when none is configured), or
 * `{ problem }` when the setting is there but is not a list of words.
 */
export function preMergeSetting(value) {
  if (value == null) return { command: null };
  if (Array.isArray(value) && value.length && value.every((v) => typeof v === 'string' && v.trim())) return { command: value };
  return { problem: 'the project\'s pre-merge step is misconfigured: "preMergeCommand" in spirality.project.json is not a list of words' };
}

/**
 * The `gh pr merge` call: a squash merge that deletes the branch, pinned to
 * the commit whose checks were read whenever GitHub named it. Never --admin.
 */
export function squashMergeArgs({ number, repo, headSha }) {
  const pin = headSha ? ['--match-head-commit', headSha] : [];
  return ['pr', 'merge', `${number}`, '--repo', repo, '--squash', '--delete-branch', ...pin];
}

// ── The pass ───────────────────────────────────────────────────────────────

/**
 * `relay`, a dry run or for real. `gh(args)` answers `{ ok, stdout, stderr }`;
 * `runStep(command, env, timeoutMs)` runs the pre-merge step and answers as
 * `spawnSync` does; `now()` is the time written in markers. Exit 0 every
 * ticket decided (and every write read back), 1 something could not be read
 * or a write did not stick, each listed at the end.
 */
export async function runRelay({ dryRun, tracker, door, out, err, gh = runGh, git = runGit, runStep = runPreMergeStep, now = () => new Date().toISOString() }) {
  if (!door.project) { err('relay: spirality.project.json names no projectSlug.'); return 1; }
  const list = await tracker.listTickets(door.project, { open: true });
  if (!list.ok || !Array.isArray(list.body?.tickets)) {
    err(`relay: could not read the queue: ${list.problem ?? 'the tracker answered without a ticket list.'}`);
    return 1;
  }
  const ready = list.body.tickets.filter((t) => statusOf(t) === READY_TO_LAUNCH).sort(byPriorityThenAge);
  const asked = list.body.tickets.filter((t) => statusOf(t) === NEEDS_YOUR_INPUT).sort(byPriorityThenAge);
  err(`relay${dryRun ? ' — DRY RUN, nothing will be written' : ''}: ${ready.length} "Ready to launch", ${asked.length} "Needs your input" in list ${door.queueList}`);

  const unchecked = [];
  const stalled = [];
  const openTickets = list.body.tickets;
  const say = (t, outcome, detail) => out(relayLine(t, outcome, detail));
  const rules = { operatorId: door.operatorId, mergeWords: door.mergeWords, loopTags: door.loopTags };
  const repo = String(door.githubRepo ?? '');
  const who = door.operatorName || 'Dane';

  // ── The writes, each read back (CLAUDE.md rule 6) ────────────────────────

  /** The ticket's comments as they read now, or null. */
  const commentsNow = async (id) => {
    const back = await tracker.getTicket(id);
    return back.ok && Array.isArray(back.body?.comments) ? back.body.comments : null;
  };

  /** Post a note on the ticket and read it back. The id, or null (said in `unchecked`). */
  const postNote = async (ticket, body, about) => {
    const wrote = await tracker.postComment(ticket.id, stamped(body));
    if (!wrote.ok) { unchecked.push(`${ticket.id}: ${about}, but the note FAILED to post (${wrote.problem}) — ${who} has not been told`); return null; }
    const id = String(wrote.body?.id ?? '');
    const stored = (await commentsNow(ticket.id))?.find((c) => String(c.id) === id);
    if (!id || !stored || !String(stored.body ?? '').trim()) { unchecked.push(`${ticket.id}: ${about}, but the note did not read back intact (id ${id || 'none'})`); return null; }
    return id;
  };

  /**
   * Write the marker under his merge word and read it back. True only when
   * it stuck; an unverified marker means the next pass may act on the same
   * word again, which is said, never assumed away.
   */
  const markWord = async (ticket, wordId, what) => {
    const wanted = readMarker(`${MARKER_TAG} ${what}`);
    const wrote = await tracker.postReply(ticket.id, wordId, stamped(`${MARKER_TAG} ${what} — ${now()}`));
    if (!wrote.ok) {
      unchecked.push(`${ticket.id} comment ${wordId}: acted on the merge command (${what}) but could NOT write the marker (${wrote.problem}) — the NEXT pass will see this word as unhandled`);
      return false;
    }
    const replies = ((await commentsNow(ticket.id)) ?? []).filter((c) => c && c.parent != null && String(c.parent) === String(wordId));
    const stuck = replies.some((r) => { const m = readMarker(r.body); return m && m.kind === wanted.kind && m.reason === wanted.reason; });
    if (!stuck) unchecked.push(`${ticket.id} comment ${wordId}: the merge marker did not read back — the NEXT pass may act on this word again`);
    return stuck;
  };

  /**
   * Move a merged ticket to its destination, guarded on Ready to launch, the
   * assignee cleared, and read back. Answers 'moved' only when it stuck;
   * 'moved-away' when the ticket left Ready to launch first (no later pass
   * looks at it, so a session has to); 'failed' otherwise (the ticket is
   * still in Ready to launch, so the next pass finishes the move).
   */
  const NEXT_PASS = 'the next pass finishes the move';
  const MOVED_AWAY = 'it left Ready to launch before the move, so it was left where it is and no later pass will look at it; a session should';
  const moveMerged = async (ticket, prNumber, dest) => {
    const wrote = await tracker.changeTicket(ticket.id, { status: statusOf(dest.status), assignee: null, ifStatus: READY_TO_LAUNCH });
    if (wrote.status === 409) { unchecked.push(`${ticket.id}: PR #${prNumber} MERGED but the ticket moved out of Ready to launch before it could go to ${dest.status} — left where it is; no later pass looks at it, so a session should`); return 'moved-away'; }
    if (!wrote.ok) { unchecked.push(`${ticket.id}: PR #${prNumber} MERGED but the ticket did NOT move to ${dest.status} (${wrote.problem}) — ${NEXT_PASS}`); return 'failed'; }
    const back = await tracker.getTicket(ticket.id);
    const status = back.ok ? statusOf(back.body) : '';
    if (status !== statusOf(dest.status)) { unchecked.push(`${ticket.id}: PR #${prNumber} MERGED but the move to ${dest.status} did not stick (${back.ok ? `reads back "${back.body?.status ?? '?'}"` : 'could not be read back'}) — ${NEXT_PASS}`); return 'failed'; }
    if (back.body?.assignee != null) unchecked.push(`${ticket.id}: moved to ${dest.status} but the assignee did not clear (${back.body.assignee})`);
    return 'moved';
  };
  const notMoved = (result) => (result === 'moved-away' ? MOVED_AWAY : 'the next pass tries again');

  /**
   * main just moved (WC-292): tell every ticket still in flight whether the
   * merge matters to its branch, so its next pass catches up before review.
   * Runs after a merge already recorded; a failure is listed, never thrown.
   */
  const afterMainMoved = async (ticket, prNumber) => {
    let news;
    try {
      news = await tellMainMoved({ mergedNumber: prNumber, tracker, door, gh, git });
    } catch (e) {
      news = { lines: [], problems: [`the step stopped (${e?.message ?? e})`], told: 0 };
    }
    for (const l of news.lines) out(`  main-moved\t${l}`);
    unchecked.push(...news.problems.map((p) => `main-moved after PR #${prNumber}: ${p}`));
    say(ticket, 'main-moved', `${news.told} in-flight ticket(s) told that PR #${prNumber} moved main`);
  };

  /**
   * After a merge is recorded on one word, every OTHER standing merge word
   * of his on the ticket is spent too, read back: a second "merge" (or one
   * written while the step ran) must not stand into the ticket's next round,
   * where it would be refused as older than that round's PASS and would keep
   * a hand-merged PR of that round in Ready to launch. True when all stuck.
   */
  const spendOtherWords = async (ticket, wordId, prNumber, mergedAt) => {
    const all = await commentsNow(ticket.id);
    if (!all) { unchecked.push(`${ticket.id}: PR #${prNumber} is merged, but the ticket could not be re-read to mark ${who}'s other merge commands spent — one may still stand into the next round`); return false; }
    let ok = true;
    for (const w of standingMergeWords(all, rules).filter((x) => String(x.id) !== String(wordId))) {
      ok = (await markWord(ticket, w.id, `merged PR #${prNumber} at ${mergedAt} (on comment ${wordId})`)) && ok;
    }
    return ok;
  };

  /** How It Ended `done` on a ticket that went Live, read back. A ticket going back to Queued is not ended. */
  const markDone = async (ticket, dest) => {
    if (statusOf(dest.status) !== 'live') return true;
    const set = await setClass(tracker, ticket.id, { outcome: 'done' });
    if (!set.ok) unchecked.push(`${ticket.id}: Live, but How It Ended was not saved as done: ${set.problem}`);
    return set.ok;
  };

  /** Refuse on the ticket, once: a note naming the gate, then the marker under his word. */
  const refuseFor = (ticket, decision) => async (why, plainEnglish) => {
    if (decision.prior === why) { say(ticket, 'refused-quiet', `${why} (already said; nothing posted)`); return; }
    if (dryRun) { say(ticket, 'would-refuse', why); return; }
    const body = [
      `Merge refused: ${why}.`,
      plainEnglish,
      `Your merge command (comment ${decision.word.id}) still stands: the next pass merges the moment this clears, and says nothing more while this same reason holds.`,
      '(Automatic — relay merge step.)',
    ].filter(Boolean).join('\n\n');
    const noteId = await postNote(ticket, body, `merge refused (${why})`);
    if (!noteId) { say(ticket, 'unchecked', why); return; }
    const stuck = await markWord(ticket, decision.word.id, `refused: ${why}`);
    say(ticket, 'refused', `${why} — explained in comment ${noteId}, marker ${stuck ? 'verified' : 'UNVERIFIED'}`);
  };

  // ── A PR already merged ───────────────────────────────────────────────────

  /**
   * Its own PR merged with no merge word here (another ticket's merge, a
   * merge by hand, or an earlier pass that could not record it). MOVE FIRST,
   * the ticket re-read just before: if he moved it meanwhile, his move stands.
   */
  const finishElsewhere = async (ticket, pr, prJson) => {
    const mergedAt = String(prJson.mergedAt || '').trim();
    const fresh = await tracker.getTicket(ticket.id);
    if (!fresh.ok) {
      unchecked.push(`${ticket.id}: PR #${pr.number} is merged, but the ticket could not be re-read before the move — not moved this pass`);
      say(ticket, 'unchecked', 'could not re-read the ticket before the move');
      return;
    }
    if (statusOf(fresh.body) !== READY_TO_LAUNCH) { say(ticket, 'skip', `it moved to "${fresh.body?.status || '?'}" during this pass — left where it is`); return; }
    // Where it goes is read from the description as it is now, not as listed.
    const dest = afterMerge(fresh.body?.description);
    const moved = await moveMerged(ticket, pr.number, dest);
    if (moved !== 'moved') {
      say(ticket, 'unchecked', `PR #${pr.number} is already merged, but the move to "${dest.status}" FAILED — nothing recorded; ${notMoved(moved)}`);
      return;
    }
    const body = [
      `Merged elsewhere: PR #${pr.number} (${pr.url}), this ticket's own pull request, was merged into ${MAIN_BRANCH}${mergedAt ? ` at ${noteTime(mergedAt)}` : ''}, with no merge word from ${who} on this ticket: it went in under another ticket's merge, by hand on GitHub, or by an earlier pass that could not record it. Nothing is left to merge, so this records it.`,
      statusOf(dest.status) === 'live' ? `This ticket is now Live (${dest.why}).` : `This ticket goes back to ${dest.status} for the next build pass, because ${dest.why}.`,
      '(Automatic — relay merge step.)',
    ].join('\n\n');
    const noteId = await postNote(ticket, body, `PR #${pr.number} merged elsewhere and the ticket moved to ${dest.status}`);
    await markDone(ticket, dest);
    say(ticket, 'merged-elsewhere', `PR #${pr.number}${mergedAt ? ` merged at ${mergedAt}` : ''} with no merge word here; ticket -> ${dest.status} (verified)${noteId ? '' : ' (note FAILED, see below)'} (${dest.why})`);
    await afterMainMoved(ticket, pr.number);
  };

  /**
   * This lane already merged PR #n and recorded it (a spent marker, or its
   * merge note), but the move did not happen then. Finish only the move and
   * How It Ended: no second note, and never "merged elsewhere".
   */
  const finishRecorded = async (ticket, pr, record) => {
    const fresh = await tracker.getTicket(ticket.id);
    if (!fresh.ok) {
      unchecked.push(`${ticket.id}: PR #${pr.number}'s merge is recorded here, but the ticket could not be re-read before the move — not moved this pass`);
      say(ticket, 'unchecked', 'could not re-read the ticket before the move');
      return;
    }
    if (statusOf(fresh.body) !== READY_TO_LAUNCH) { say(ticket, 'skip', `it moved to "${fresh.body?.status || '?'}" during this pass — left where it is`); return; }
    const dest = afterMerge(fresh.body?.description);
    const moved = await moveMerged(ticket, pr.number, dest);
    if (moved !== 'moved') {
      say(ticket, 'unchecked', `PR #${pr.number}'s merge is recorded (comment ${record.id}), but the move to "${dest.status}" FAILED again; ${notMoved(moved)}`);
      return;
    }
    await markDone(ticket, dest);
    say(ticket, 'finished', `PR #${pr.number}'s merge was already recorded (comment ${record.id}) and only the move was left; ticket -> ${dest.status} (verified), no new note (${dest.why})`);
  };

  /** Its own PR already merged, with his word standing: move first, then record it and spend the word. */
  const finishWithWord = async (ticket, decision, pr, prJson, dest) => {
    const mergedAt = String(prJson.mergedAt || '').trim();
    const moved = await moveMerged(ticket, pr.number, dest);
    if (moved !== 'moved') {
      say(ticket, 'unchecked', `PR #${pr.number} is already merged, but the move to "${dest.status}" FAILED — nothing recorded, ${who}'s comment ${decision.word.id} left open; ${notMoved(moved)}`);
      return;
    }
    const body = [
      `Merged: PR #${pr.number} (${pr.url}) was already merged into ${MAIN_BRANCH}${mergedAt ? ` at ${noteTime(mergedAt)}` : ''} when this step came to merge it on your comment ${decision.word.id}: an earlier pass merged it and could not record it, or it was merged by hand on GitHub. Nothing was left to merge, so this records it.`,
      statusOf(dest.status) === 'live' ? `This ticket is now Live (${dest.why}).` : `This ticket goes back to ${dest.status} for the next build pass, because ${dest.why}.`,
      '(Automatic — relay merge step.)',
    ].join('\n\n');
    const noteId = await postNote(ticket, body, `PR #${pr.number} already merged and the ticket moved to ${dest.status}`);
    const stuck = await markWord(ticket, decision.word.id, `merged PR #${pr.number} at ${mergedAt || 'an unknown time'}`);
    const othersSpent = await spendOtherWords(ticket, decision.word.id, pr.number, mergedAt || 'an unknown time');
    await markDone(ticket, dest);
    const failed = [!noteId && 'note FAILED', !stuck && 'marker UNVERIFIED', !othersSpent && 'other merge words UNSPENT'].filter(Boolean);
    say(ticket, 'already-merged', `PR #${pr.number}${mergedAt ? ` merged at ${mergedAt}` : ''}; ticket -> ${dest.status} (verified); recorded on ${who}'s comment ${decision.word.id}${failed.length ? ` (${failed.join(', ')}, see below)` : ''} (${dest.why})`);
    await afterMainMoved(ticket, pr.number);
    await checkAhead(ticket.id, pr.number);
  };

  // No merge word of his, but the ticket's own PR may already be merged.
  // GitHub is asked only when a PR is recorded; a PR that cannot be read is
  // never treated as open or as merged.
  const finishUnasked = async (ticket, why) => {
    const top = ticket.comments.filter((c) => c && c.parent == null);
    const pr = recordedPullRequest(top);
    if (!pr) { say(ticket, 'nothing', why); return; }
    if (`${pr.owner}/${pr.repo}`.toLowerCase() !== repo.toLowerCase()) {
      unchecked.push(`${ticket.id}: the recorded PR ${pr.url} is in ${pr.owner}/${pr.repo}, not this project's ${repo || '(none named)'}, so whether it is already merged is unknown — left in Ready to launch`);
      say(ticket, 'unchecked', `PR #${pr.number} is in another repository (${pr.owner}/${pr.repo})`);
      return;
    }
    const view = gh(['pr', 'view', String(pr.number), '--repo', repo, '--json', 'state,mergedAt,baseRefName']);
    let prJson = null;
    if (view.ok) { try { prJson = JSON.parse(view.stdout); } catch { prJson = null; } }
    const state = String(prJson?.state || '').toUpperCase();
    if (!state) {
      const problem = view.ok ? 'gh returned non-JSON' : (String(view.stderr).trim().slice(0, 200) || 'gh failed');
      unchecked.push(`${ticket.id}: could not read PR #${pr.number} from GitHub (${problem}) to see whether it is already merged — left in Ready to launch`);
      say(ticket, 'unchecked', `could not read PR #${pr.number}: ${problem}`);
      return;
    }
    if (state !== 'MERGED') { say(ticket, 'nothing', why); return; }
    if (mergedInEarlierRound(ticket.comments, pr.number)) {
      say(ticket, 'nothing', `PR #${pr.number}'s merge is already recorded here and the ticket has been reviewed again since, so its new pull request was never recorded`);
      return;
    }
    // GitHub not naming the base is "not known to be main", never "main".
    if (!String(prJson.baseRefName ?? '').trim()) {
      unchecked.push(`${ticket.id}: PR #${pr.number} is merged, but GitHub did not say which branch it went into, so whether its work is live is unknown — left in Ready to launch`);
      say(ticket, 'unchecked', `PR #${pr.number} is merged, but GitHub did not name its target branch`);
      return;
    }
    if (baseProblem(prJson)) {
      say(ticket, 'nothing', `PR #${pr.number} merged into "${prJson.baseRefName}", not ${MAIN_BRANCH}, so its work is not live — left in Ready to launch`);
      return;
    }
    const recorded = mergeRecordOf(ticket.comments, pr.number);
    if (dryRun) {
      const line = finishLine(pr.number, String(prJson.mergedAt || '').trim(), afterMerge(ticket.description), Boolean(recorded));
      say(ticket, 'would-finish-merged', recorded ? `${line} (its merge is already recorded in comment ${recorded.id}; no new note)` : line);
      return;
    }
    if (recorded) { await finishRecorded(ticket, pr, recorded); return; }
    await finishElsewhere(ticket, pr, prJson);
  };

  // ── A conflict's catch-up ticket (WC-306) ─────────────────────────────────

  /** The status of the catch-up ticket a trail names: from this pass's list, else read; '' when unreadable. */
  const filedStatusOf = async (trail) => {
    if (!trail) return null;
    const listed = openTickets.find((t) => String(t.id).toUpperCase() === String(trail.id).toUpperCase());
    if (listed) return statusOf(listed);
    const read = await tracker.getTicket(trail.id);
    return read.ok ? statusOf(read.body) : '';
  };

  /** The filing plan for one PR on one waiting ticket, the twin's address filled in. */
  const planFor = async (comments, prNumber, name) => {
    const trail = findFiledCatchUp(comments, prNumber);
    const plan = filingPlan({ comments, prNumber, open: openTickets, name, filedStatus: await filedStatusOf(trail) });
    if (plan.filed && !plan.filed.url) plan.filed = { ...plan.filed, url: ticketAddress(door.apiUrl, plan.filed.id) };
    return plan;
  };

  /**
   * File the catch-up ticket, Queued and High, in WaveCenter's queue, and
   * read it back. `{ id, url }` only when it reads back with that name, in
   * Queued, with its description; otherwise null, said in `unchecked`.
   */
  const fileCatchUp = async (waiting, prNumber, name, description) => {
    const made = await tracker.createTicket(door.project, { name, description, status: 'queued', priority: 'high' });
    const id = made.ok ? String(made.body?.id ?? '') : '';
    if (!id) {
      unchecked.push(`${waiting.id}: PR #${prNumber} conflicts, and filing the catch-up ticket FAILED (${made.ok ? 'the tracker gave no id' : made.problem}) — the next pass tries again`);
      return null;
    }
    const back = await tracker.getTicket(id);
    const b = back.ok ? back.body : null;
    if (!b || String(b.name ?? '').trim() !== name || statusOf(b) !== 'queued' || String(b.description ?? '').trim() !== description.trim()) {
      const why = !b ? 'it could not be read back' : `it reads back as "${b.name}" in "${b.status || '?'}"${String(b.description ?? '').trim() === description.trim() ? '' : ' with its description not as sent'}`;
      unchecked.push(`${waiting.id}: PR #${prNumber} conflicts; catch-up ticket ${id} was created but ${why} — not counted as filed, a session must look`);
      return null;
    }
    return { id, url: ticketAddress(door.apiUrl, id) };
  };

  /** Write the `CONFLICT TICKET FILED:` line on the waiting ticket and read it back through the same reader. */
  const recordCatchUp = async (waiting, filed, prNumber, kind, refiledFrom) => {
    const noteId = await postNote(waiting, filedNote({ id: filed.id, url: filed.url, prNumber, kind, refiledFrom }), `catch-up ticket ${filed.id} filed for PR #${prNumber}`);
    if (!noteId) return false;
    const found = findFiledCatchUp(await commentsNow(waiting.id), prNumber);
    if (!found || found.id !== filed.id) {
      unchecked.push(`${waiting.id}: the "CONFLICT TICKET FILED" line for ${filed.id} posted but does not read back — the next pass finds the ticket by name instead`);
      return false;
    }
    return true;
  };

  /** His word met a conflict: file the catch-up ticket (once), say it (once), and stay quiet after, unless it is stuck. */
  const conflictAtWord = async (ticket, decision, pr, prJson, gate) => {
    const kind = KINDS.UNCHECKED;
    const branch = String(prJson.headRefName || '');
    const name = catchUpName({ prNumber: pr.number, branch, kind });
    const plan = await planFor(ticket.comments, pr.number, name);
    if (plan.act === 'cannot-tell') {
      unchecked.push(`${ticket.id}: PR #${pr.number} conflicts, and the catch-up ticket on file (${plan.filed.id}) could not be read — not counted as on file and nothing filed; a session must look`);
      say(ticket, 'unchecked', `PR #${pr.number}: ${gate.reason} — catch-up ticket ${plan.filed.id} could not be read`);
      return;
    }
    const again = plan.refiledFrom ? ` (the earlier catch-up ${plan.refiledFrom.id} is in ${plan.refiledFrom.status}; main moved again)` : '';
    const reason = handOffReason(pr.number);
    const alreadySaid = decision.prior === reason;
    const stall = alreadySaid && plan.act !== 'file'
      ? stallCheck({ at: decision.priorAt, nowMs: Date.parse(now()), filed: plan.filed, kind })
      : { stalled: false };
    if (stall.stalled) stalled.push({ kind, line: stalledLine({ ticket, prNumber: pr.number, filed: plan.filed, why: stall.why, kind }) });

    if (dryRun) {
      const filing = plan.act === 'file' ? `would file "${name}" as Queued in list ${door.queueList}${again}`
        : `catch-up ticket ${plan.filed.id} already on file${plan.recorded ? '' : ' (would record it on this ticket)'}${again}`;
      const stuck = stall.stalled ? `; STUCK: ${stall.why}` : '';
      const outcome = plan.act === 'file' ? 'would-file-catch-up' : stall.stalled ? 'would-report-stalled' : alreadySaid ? 'refused-quiet' : 'would-refuse';
      say(ticket, outcome, `PR #${pr.number}: ${gate.reason} — ${filing}${alreadySaid ? '; hand-off already said' : ''}${stuck}`);
      return;
    }

    let filed = plan.filed;
    if (plan.act === 'file') {
      const waiting = { id: ticket.id, name: ticket.name, url: ticketAddress(door.apiUrl, ticket.id) };
      filed = await fileCatchUp(ticket, pr.number, name, catchUpBody({ waiting, pr, branch, kind, wordId: decision.word.id, who }));
    }
    const recordedNow = filed && !plan.recorded ? await recordCatchUp(ticket, filed, pr.number, kind, plan.refiledFrom) : false;

    if (alreadySaid && !recordedNow && stall.stalled) { say(ticket, 'stalled', `PR #${pr.number}: ${stall.why}`); return; }
    if (alreadySaid) {
      say(ticket, recordedNow ? 'filed' : 'refused-quiet', recordedNow
        ? `PR #${pr.number}: ${gate.reason} — catch-up ticket ${filed.id} filed and recorded${again} (hand-off already said)`
        : `${gate.reason} (already said; nothing posted)${filed ? '' : ' — the catch-up ticket could NOT be filed, see below'}`);
      return;
    }
    const noteId = await postNote(ticket, [
      handOffNote({ wordId: decision.word.id, pr, filed, who }),
      gate.said ? `GitHub said:\n\`\`\`\n${gate.said}\n\`\`\`` : '',
    ].filter(Boolean).join('\n\n'), `merge refused (${gate.reason})`);
    if (!noteId) { say(ticket, 'unchecked', gate.reason); return; }
    const stuck = await markWord(ticket, decision.word.id, `refused: ${reason}`);
    say(ticket, 'refused', `PR #${pr.number}: ${gate.reason} — explained in comment ${noteId}, marker ${stuck ? 'verified' : 'UNVERIFIED'}${filed ? `, catch-up ticket ${filed.id}${again}` : ', NO catch-up ticket'}`);
  };

  // ── After a merge: every other Ready to launch PR against the new main ────

  /**
   * Run once per merge this pass makes, after it is recorded. Each other
   * Ready to launch ticket's PR is checked with `git merge-tree` against
   * the fresh main: clean is said (his word catches it up), a conflict gets
   * its catch-up ticket filed now. One ticket's failure never stops the rest.
   */
  const checkAhead = async (mergedTicketId, mergedNumber) => {
    const others = openTickets.filter((t) => statusOf(t) === READY_TO_LAUNCH && String(t.id) !== String(mergedTicketId));
    if (!others.length) return;
    const fetched = git(['fetch', 'origin', '--quiet']);
    for (const listed of others) {
      try {
        const read = await tracker.getTicket(listed.id);
        if (!read.ok) { unchecked.push(`${listed.id}: could not be read to check it against main after PR #${mergedNumber} merged (${read.problem})`); say(listed, 'ahead-unchecked', `could not read the ticket after PR #${mergedNumber} merged`); continue; }
        const ticket = read.body;
        if (statusOf(ticket) !== READY_TO_LAUNCH) continue;
        const pr = recordedPullRequest((ticket.comments ?? []).filter((x) => x && x.parent == null));
        if (!pr || `${pr.owner}/${pr.repo}`.toLowerCase() !== repo.toLowerCase() || Number(pr.number) === Number(mergedNumber)) continue;
        const view = gh(['pr', 'view', String(pr.number), '--repo', repo, '--json', 'state,headRefName,baseRefName,mergeable']);
        let prJson = null;
        if (view.ok) { try { prJson = JSON.parse(view.stdout); } catch { prJson = null; } }
        if (!prJson) { unchecked.push(`${ticket.id}: PR #${pr.number} could not be read from GitHub to check it against main after PR #${mergedNumber} merged`); say(ticket, 'ahead-unchecked', `could not read PR #${pr.number}`); continue; }
        if (String(prJson.state).toUpperCase() !== 'OPEN' || baseProblem(prJson)) continue;
        const branch = String(prJson.headRefName || '');
        const verdict = fetched.status === 0
          ? readMergeTree(git(mergeTreeArgs(MAIN_BRANCH, branch)))
          : { kind: 'cannot-tell', files: [], reason: `git fetch failed (${String(fetched.stderr).trim().slice(0, 200) || `exit ${fetched.status}`})` };
        if (verdict.kind === 'cannot-tell') {
          unchecked.push(`${ticket.id}: PR #${pr.number} could not be checked against main after PR #${mergedNumber} merged (${verdict.reason}) — nothing filed; his merge word meets the merge step as before`);
          say(ticket, 'ahead-unchecked', `PR #${pr.number}: ${verdict.reason}`);
          continue;
        }
        if (verdict.kind === 'clean') { say(ticket, 'catch-up-locally', `PR #${pr.number}: ${cleanSentence({ base: MAIN_BRANCH, branch, github: prJson.mergeable })}`); continue; }

        const kind = KINDS.CONFIRMED;
        const what = conflictSentence({ files: verdict.files, github: prJson.mergeable });
        const name = catchUpName({ prNumber: pr.number, branch, kind });
        const plan = await planFor(ticket.comments, pr.number, name);
        if (plan.act === 'cannot-tell') {
          unchecked.push(`${ticket.id}: PR #${pr.number} conflicts, and the catch-up ticket on file (${plan.filed.id}) could not be read — nothing filed; a session must look`);
          say(ticket, 'ahead-unchecked', `PR #${pr.number}: ${what} — catch-up ticket ${plan.filed.id} could not be read`);
          continue;
        }
        let filed = plan.filed;
        if (plan.act === 'file') {
          const waiting = { id: ticket.id, name: ticket.name, url: ticketAddress(door.apiUrl, ticket.id) };
          filed = await fileCatchUp(ticket, pr.number, name, catchUpBody({ waiting, pr, branch, kind, ahead: { mergedNumber, files: verdict.files }, who }));
          if (!filed) { say(ticket, 'ahead-unchecked', `PR #${pr.number}: ${what} — the catch-up ticket was NOT filed, see below`); continue; }
        }
        if (!plan.recorded) await recordCatchUp(ticket, filed, pr.number, kind, plan.refiledFrom);
        say(ticket, 'ahead-conflict', `PR #${pr.number}: ${what} — catch-up ticket ${filed.id} ${plan.act === 'file' ? 'filed' : 'already on file'}`);
      } catch (e) {
        unchecked.push(`${listed.id}: the check against main after PR #${mergedNumber} merged stopped on this ticket (${e.message})`);
        say(listed, 'ahead-unchecked', `the check stopped on this ticket: ${e.message}`);
      }
    }
  };

  // ── His answers and his close word (WC-293, handBack.mjs) ─────────────────

  const answerRules = { operatorId: door.operatorId, loopTags: door.loopTags, who };

  /**
   * A recorded PR's state on GitHub: null for none; `{ number, state }`,
   * with state '' and a `why` when it could not be read (never a guess).
   */
  const prStateOf = (found) => {
    if (!found) return null;
    if (`${found.owner}/${found.repo}`.toLowerCase() !== repo.toLowerCase()) {
      return { number: found.number, state: '', why: `the recorded PR is in ${found.owner}/${found.repo}, not ${repo || '(none named)'}` };
    }
    const view = gh(['pr', 'view', String(found.number), '--repo', repo, '--json', 'state,number']);
    if (!view.ok) return { number: found.number, state: '', why: String(view.stderr).trim().slice(0, 200) || 'gh failed' };
    try { return { number: found.number, state: String(JSON.parse(view.stdout)?.state || '') }; } catch { return { number: found.number, state: '', why: 'gh returned non-JSON' }; }
  };

  /** Write a reply under his answer and read it back: true only when `landed(replies)` says it stuck. */
  const replyUnder = async (ticket, answerId, body, landed) => {
    const wrote = await tracker.postReply(ticket.id, answerId, stamped(body));
    if (!wrote.ok) return { ok: false, why: wrote.problem };
    const all = await commentsNow(ticket.id);
    if (!all) return { ok: false, why: 'the ticket could not be read back' };
    return landed(repliesUnder(all, answerId)) ? { ok: true } : { ok: false, why: 'it did not read back' };
  };

  /**
   * Move the ticket out of `from` to `target`, guarded on `from`, the
   * assignee cleared, and read back. `{ result: 'moved' | 'moved-away' | 'failed' | 'unknown', why, now, stillHis }`.
   * 'unknown': the tracker took the write but the ticket could not be read
   * back, twice, so whether it moved cannot be told; never reported as still
   * his, because a move that landed is never looked at again (exit 1, a
   * session must look).
   */
  const moveFrom = async (ticket, from, target) => {
    const wrote = await tracker.changeTicket(ticket.id, { status: target, assignee: null, ifStatus: from });
    if (wrote.status === 409) return { result: 'moved-away' };
    if (!wrote.ok) return { result: 'failed', why: wrote.problem, now: '', stillHis: true };
    let back = await tracker.getTicket(ticket.id);
    if (!back.ok) back = await tracker.getTicket(ticket.id);
    if (!back.ok) return { result: 'unknown', why: `the move was accepted, but the ticket could not be read back (${back.problem})` };
    const now = statusOf(back.body);
    if (now !== target) {
      return { result: 'failed', why: `the ticket reads back as "${back.body?.status || '?'}"`, now: back.body?.status ?? '', stillHis: now === from };
    }
    if (back.body?.assignee != null) unchecked.push(`${ticket.id}: moved to "${displayOf(target)}" but the assignee did not clear (${back.body.assignee})`);
    return { result: 'moved' };
  };

  /** How It Ended on a ticket that went Live, when its work is merged; read back. */
  const setEnding = async (ticket, ending) => {
    if (!ending) return true;
    const set = await setClass(tracker, ticket.id, { outcome: ending });
    if (!set.ok) unchecked.push(`${ticket.id}: Live, but How It Ended was not saved as ${ending}: ${set.problem}`);
    return set.ok;
  };

  /**
   * His close word on a Ready to launch ticket (closePlan). Live once its
   * work is merged; otherwise the reason, said once under his word. True
   * when it decided the ticket, so the merge step does not also act on it.
   */
  const closeReady = async (ticket) => {
    const verdict = answerToCard(ticket.comments, answerRules);
    if (verdict.state !== 'answered' || !isCloseWord(verdict.answer?.body)) return false;
    const answerId = verdict.answer.id;
    const replies = repliesUnder(ticket.comments, answerId);
    if (showsDone(replies)) return false;
    const ownPr = prStateOf(recordedPullRequest(ticket.comments.filter((c) => c && c.parent == null)));
    const unstuckPr = ownPr ? null : prStateOf(unstuckPullRequest(ticket.description));
    const plan = closePlan({ verdict, replies, ownPr, unstuckPr });
    if (plan.act === 'not-close') return false;
    if (plan.act === 'cannot-tell') {
      unchecked.push(`${ticket.id}: ${who} said to close it, but ${plan.why}`);
      say(ticket, 'unchecked', plan.why);
      return true;
    }
    if (plan.act === 'refused-quiet') { say(ticket, 'close-refused-quiet', plan.why); return true; }
    if (plan.act === 'refuse') {
      if (dryRun) { say(ticket, 'would-refuse-close', plan.why); return true; }
      const note = await replyUnder(ticket, answerId, closeRefusedText({ why: plan.why, pending: plan.pending, at: noteTime(now()) }), (r) => latestCloseRefusal(r) === plan.why);
      if (!note.ok) {
        unchecked.push(`${ticket.id}: did not close it (${plan.why}), and the reply saying so under comment ${answerId} FAILED (${note.why})`);
        say(ticket, 'unchecked', `close refused (${plan.why}); the reply did not stick`);
        return true;
      }
      say(ticket, 'close-refused', `${plan.why} — said under ${who}'s comment ${answerId}`);
      return true;
    }

    const target = plan.target;
    if (dryRun) { say(ticket, 'would-close', `-> "${displayOf(target)}" on ${who}'s comment ${answerId}: ${plan.why}`); return true; }
    // Read again right before the write: if he moved it meanwhile, his move stands.
    const fresh = await tracker.getTicket(ticket.id);
    if (!fresh.ok) {
      unchecked.push(`${ticket.id}: ${who} said to close it, but the ticket could not be re-read before the move — not closed this pass`);
      say(ticket, 'unchecked', 'could not re-read the ticket before the move');
      return true;
    }
    if (statusOf(fresh.body) !== READY_TO_LAUNCH) { say(ticket, 'skip', `it moved to "${fresh.body?.status || '?'}" during this pass — left where it is`); return true; }
    const moved = await moveFrom(ticket, READY_TO_LAUNCH, target);
    if (moved.result === 'moved-away') { say(ticket, 'skip', 'it moved out of Ready to launch during this pass — left where it is'); return true; }
    if (moved.result === 'unknown') {
      // No retry claim: if the move landed, no pass reads this ticket again.
      unchecked.push(`${ticket.id}: ${who} said to close it; ${moved.why}, so whether it is now "${displayOf(target)}" is unknown — a session must look`);
      say(ticket, 'unchecked', `move to "${displayOf(target)}" unknown (${moved.why})`);
      return true;
    }
    if (moved.result !== 'moved') {
      // No done reply was written, so the next pass reads this again and retries.
      unchecked.push(`${ticket.id}: ${who} said to close it and its work is merged, but the move to "${displayOf(target)}" FAILED (${moved.why}) — the next pass tries again`);
      say(ticket, 'unchecked', `move to "${displayOf(target)}" failed (${moved.why})`);
      return true;
    }
    await setEnding(ticket, endingFor({ target, pr: ownPr, unstuckPr }));
    const done = await replyUnder(ticket, answerId, doneText({ target, at: noteTime(now()) }), showsDone);
    if (!done.ok) unchecked.push(`${ticket.id}: closed to "${displayOf(target)}", but the reply saying so under comment ${answerId} FAILED (${done.why})`);
    say(ticket, 'closed', `-> "${displayOf(target)}" on ${who}'s comment ${answerId}, reply ${done.ok ? 'verified' : 'UNVERIFIED'}: ${plan.why}`);
    return true;
  };

  /**
   * One `Needs your input` ticket: his answer to the newest question card
   * moves it by the contract's table (handBackPlan), read back, then his
   * answer is marked spent so a ticket he parks there again stays put.
   */
  const decideAsked = async (listed) => {
    const read = await tracker.getTicket(listed.id);
    if (!read.ok) {
      unchecked.push(`${listed.id}: could not read the ticket and its comments (${read.problem}) — not moved this pass`);
      say(listed, 'unchecked', 'could not read the ticket');
      return;
    }
    const ticket = read.body;
    if (!Array.isArray(ticket.comments)) {
      unchecked.push(`${ticket.id}: the tracker gave the ticket without its comments, so whether ${who} answered is unknown — not moved this pass`);
      say(ticket, 'unchecked', 'the ticket came back without its comments');
      return;
    }
    if (rules.operatorId == null || String(rules.operatorId).trim() === '') {
      unchecked.push(`${ticket.id}: spirality.project.json names no operator, so whose word is an answer is unknown — not moved this pass`);
      say(ticket, 'unchecked', 'no operator is named, so his word cannot be told from anyone else\'s');
      return;
    }
    const verdict = answerToCard(ticket.comments, answerRules);
    const replies = verdict.state === 'answered' ? repliesUnder(ticket.comments, verdict.answer.id) : [];
    // GitHub is asked only when the answer still stands.
    const pr = verdict.state === 'answered' && !showsDone(replies)
      ? prStateOf(recordedPullRequest(ticket.comments.filter((c) => c && c.parent == null)))
      : null;
    const plan = handBackPlan({ verdict, replies, pr, merged: () => afterMerge(ticket.description) });
    if (plan.act === 'waiting') { say(ticket, 'waiting', `waiting on ${who}: ${plan.why}`); return; }
    if (plan.act === 'cannot-tell') {
      unchecked.push(`${ticket.id}: ${who} answered, but ${plan.why}`);
      say(ticket, 'unchecked', plan.why);
      return;
    }
    if (plan.act !== 'move') { say(ticket, plan.act, plan.why); return; }

    const target = plan.target;
    const answerId = verdict.answer.id;
    if (dryRun) { say(ticket, 'would-hand-back', `-> "${displayOf(target)}" on ${who}'s comment ${answerId}: ${plan.why}`); return; }
    // The list was read at the start of the pass and the merges may have
    // taken minutes since: read again right before the write.
    const fresh = await tracker.getTicket(ticket.id);
    if (!fresh.ok) {
      unchecked.push(`${ticket.id}: ${who} answered, but the ticket could not be re-read before the move — not moved this pass`);
      say(ticket, 'unchecked', 'could not re-read the ticket before the move');
      return;
    }
    const before = statusOf(fresh.body);
    if (before !== NEEDS_YOUR_INPUT) { say(ticket, 'skip', `it moved to "${fresh.body?.status || '?'}" during this pass — left where it is`); return; }
    const moved = await moveFrom(ticket, NEEDS_YOUR_INPUT, target);
    if (moved.result === 'moved-away') { say(ticket, 'skip', 'it moved out of Needs your input during this pass — left where it is'); return; }
    if (moved.result === 'unknown') {
      // Not "still in Needs your input": if the move landed, no pass reads
      // this ticket again and the done marker is never written.
      unchecked.push(`${ticket.id}: ${who} answered; ${moved.why}, so whether it is now "${displayOf(target)}" is unknown — a session must look, no later pass will retry`);
      say(ticket, 'unchecked', `move to "${displayOf(target)}" unknown (${moved.why})`);
      return;
    }
    if (moved.result !== 'moved') {
      unchecked.push(moved.stillHis
        ? `${ticket.id}: ${who} answered, but the move to "${displayOf(target)}" FAILED (${moved.why}) — still in "Needs your input"; the next pass reads it again and tries again`
        : `${ticket.id}: ${who} answered; the move to "${displayOf(target)}" was accepted but the ticket reads back as "${moved.now}" — a session must look, no later pass will retry`);
      // Said under his answer ONCE, not every ten minutes while the write keeps failing.
      if (!plan.failureNoted) {
        const note = await replyUnder(ticket, answerId, failureText({ target, before: 'Needs your input', now: moved.now, why: moved.why, stillHis: moved.stillHis, at: noteTime(now()) }), showsFailure);
        if (!note.ok) unchecked.push(`${ticket.id}: could not record the failed move under comment ${answerId} either (${note.why})`);
      }
      say(ticket, 'unchecked', `move to "${displayOf(target)}" failed (${moved.why})`);
      return;
    }
    await setEnding(ticket, endingFor({ target, pr }));
    // Spent only AFTER the move read back: a marker on a move that did not
    // happen would stop the retry.
    const done = await replyUnder(ticket, answerId, doneText({ target, at: noteTime(now()) }), showsDone);
    if (!done.ok) unchecked.push(`${ticket.id}: moved to "${displayOf(target)}", but the hand-back marker under comment ${answerId} FAILED (${done.why}) — parking this ticket here again by hand could release it again`);
    say(ticket, 'handed-back', `-> "${displayOf(target)}" on ${who}'s comment ${answerId}, marker ${done.ok ? 'verified' : 'UNVERIFIED'}: ${plan.why}`);
  };

  // ── One Ready to launch ticket ────────────────────────────────────────────

  const decideReady = async (listed) => {
    const read = await tracker.getTicket(listed.id);
    if (!read.ok) {
      unchecked.push(`${listed.id}: could not read the ticket and its comments (${read.problem}) — not decided this pass`);
      say(listed, 'unchecked', 'could not read the ticket');
      return;
    }
    const ticket = read.body;
    // His close word first (WC-293): a ticket it decides is not also merged.
    if (statusOf(ticket) === READY_TO_LAUNCH && Array.isArray(ticket.comments) && rules.operatorId != null
      && String(rules.operatorId).trim() !== '' && await closeReady(ticket)) return;
    const decision = mergeWordDecision({ ticket, comments: ticket.comments }, rules);
    if (decision.act === 'unreadable') {
      unchecked.push(`${ticket.id}: ${decision.why} — not decided this pass`);
      say(ticket, 'unchecked', Array.isArray(ticket.comments) ? 'no operator is named, so his word cannot be told from anyone else\'s' : 'the ticket came back without its comments');
      return;
    }
    if (decision.act === 'nothing') {
      if (statusOf(ticket) === READY_TO_LAUNCH) await finishUnasked(ticket, decision.why);
      else say(ticket, 'nothing', decision.why);
      return;
    }
    const refuse = refuseFor(ticket, decision);
    if (decision.act === 'refuse') { await refuse(decision.why, 'This ticket is not in a state a script may merge from.'); return; }

    const pr = decision.pr;
    if (`${pr.owner}/${pr.repo}`.toLowerCase() !== repo.toLowerCase()) {
      unchecked.push(`${ticket.id}: the recorded PR ${pr.url} is in ${pr.owner}/${pr.repo}, not this project's ${repo || '(none named)'} — not merged; an agent session has to look`);
      say(ticket, 'unchecked', `PR #${pr.number} is in another repository (${pr.owner}/${pr.repo})`);
      return;
    }
    const view = gh(['pr', 'view', String(pr.number), '--repo', repo, '--json', PR_FIELDS.join(',')]);
    if (!view.ok) {
      unchecked.push(`${ticket.id}: could not read PR #${pr.number} from GitHub (${String(view.stderr).trim().slice(0, 200)}) — merge authorization still pending`);
      say(ticket, 'unchecked', `could not read PR #${pr.number}`);
      return;
    }
    let prJson;
    try { prJson = JSON.parse(view.stdout); } catch { prJson = null; }
    if (!prJson || typeof prJson !== 'object') {
      unchecked.push(`${ticket.id}: gh returned non-JSON for PR #${pr.number} — merge authorization still pending`);
      say(ticket, 'unchecked', `PR #${pr.number} unreadable`);
      return;
    }
    const notMergeable = `PR #${pr.number} is not in a state that can be merged safely.`;
    // Before anything else, merged or open: this lane only ever lands work on main.
    const offMain = baseProblem(prJson);
    if (offMain) {
      await refuse(offMain, `${notMergeable} This lane merges only into ${MAIN_BRANCH}: a pull request aimed at another branch would put nothing on the live site, so the pre-merge step was not run and nothing was merged. Point the PR at ${MAIN_BRANCH} on GitHub, or close this ticket.`);
      return;
    }
    let gate = githubGate(prJson);
    if (gate.action === 'refuse' && String(prJson.state || '').toUpperCase() === 'MERGED') {
      const mergedAt = String(prJson.mergedAt || '').trim();
      const mergedMs = Date.parse(mergedAt);
      if (Number.isFinite(mergedMs) && decision.passedAt > 0 && mergedMs < decision.passedAt) {
        // One line per ticket: the dry run names the case, a real pass refuses.
        if (dryRun) { say(ticket, 'stale-merged', `PR #${pr.number} merged at ${mergedAt}, before the newest PASS verdict, so it belongs to an earlier round — refused as before`); return; }
        await refuse(gate.reason, `${notMergeable} It merged at ${noteTime(mergedAt)}, before the newest PASS verdict, so it belongs to an earlier round.`);
        return;
      }
      const dest = afterMerge(ticket.description);
      if (dryRun) { say(ticket, 'would-finish-merged', finishLine(pr.number, mergedAt, dest, true)); return; }
      await finishWithWord(ticket, decision, pr, prJson, dest);
      return;
    }
    // Behind main: the machine's own job. Catch it up through GitHub, let the
    // checks re-run, and decide on a later pass against the new run — never
    // merge on a green that described an older branch.
    if (gate.action === 'update-branch') {
      if (dryRun) { say(ticket, 'would-update-branch', `PR #${pr.number}: ${gate.reason}`); return; }
      const upd = gh(['pr', 'update-branch', String(pr.number), '--repo', repo]);
      if (upd.ok) { say(ticket, 'caught-up', `PR #${pr.number} was behind main; caught up, its checks re-run, the next pass decides`); return; }
      const said = ghSaid(upd);
      // Only GitHub saying "conflict" is a conflict. A 502, a rate limit or a
      // sign-in failure is this machine not knowing: his word is left
      // untouched, nothing is posted, and the next pass tries again.
      if (!/\bconflict/i.test(said)) {
        unchecked.push(`${ticket.id}: PR #${pr.number} is behind main and \`gh pr update-branch\` failed without naming a conflict (${said.split('\n').at(-1) || 'it printed nothing'}) — nothing written; the next pass tries again`);
        say(ticket, 'unchecked', `PR #${pr.number} could not be caught up with main, and GitHub did not say it conflicts`);
        return;
      }
      // The reason stays the same words every pass (it is the once-only
      // key); what GitHub said goes in the note.
      gate = { action: 'conflict', reason: 'the branch could not be caught up with main', said };
    }
    if (gate.action === 'wait') { say(ticket, 'waiting', `PR #${pr.number}: ${gate.reason}`); return; }
    if (gate.action === 'refuse') { await refuse(gate.reason, notMergeable); return; }
    // A conflict is never resolved by a script: a catch-up ticket is filed
    // for a build pass (WC-306), and his word stands until the branch is clean.
    if (gate.action === 'conflict') { await conflictAtWord(ticket, decision, pr, prJson, gate); return; }

    // Every gate holds. The ticket is read again right before the decision:
    // if it moved meanwhile, that move stands.
    const again = await tracker.getTicket(ticket.id);
    if (!again.ok) {
      unchecked.push(`${ticket.id}: could not re-read the ticket before the merge (${again.problem}) — not decided this pass`);
      say(ticket, 'unchecked', 'could not re-read the ticket before the merge');
      return;
    }
    if (statusOf(again.body) !== READY_TO_LAUNCH) {
      say(ticket, 'skip', `it moved to "${again.body.status || '?'}" during this pass — left where it is`);
      return;
    }
    let dest = afterMerge(again.body.description);
    const setting = preMergeSetting(door.preMergeCommand);
    if (setting.problem) {
      await refuse(setting.problem, 'WaveCenter runs its own step before every merge, and its setting could not be read as a command, so the step was not run and nothing was merged. A session has to fix the setting.');
      return;
    }
    const preMerge = setting.command;
    const headSha = String(prJson.headRefOid || '');
    if (dryRun) {
      const step = preMerge
        ? `would first run the pre-merge step \`${commandLine(preMerge)}\` for ${headSha.slice(0, 12) || 'an unknown commit'} (not run in a dry run), then merge `
        : 'would merge ';
      say(ticket, 'would-merge', `${step}PR #${pr.number} (${gate.reason}); then "${dest.status}" because ${dest.why}`);
      return;
    }

    // The pre-merge step first, from the exact commit about to merge.
    let stepTail = null;
    if (preMerge) {
      if (!headSha) {
        await refuse(`the project's pre-merge step (\`${commandLine(preMerge)}\`) was not run: GitHub did not say which commit the PR's branch is at`,
          'WaveCenter runs its own step before every merge, and that step has to be told the exact commit about to merge. GitHub did not give one, so the step was not run and nothing was merged.');
        return;
      }
      const result = runStep(preMerge, stepEnvironment({ prNumber: pr.number, prUrl: pr.url, headSha, baseBranch: prJson.baseRefName, ticketId: ticket.id }), PRE_MERGE_TIMEOUT_MS);
      const step = readStepResult(preMerge, result);
      if (!step.ok) { await refuse(step.why, step.detail); return; }
      stepTail = step.tail;

      // The step can take minutes. Read the ticket again AFTER it: if he
      // moved the ticket or his word no longer stands, nothing merges.
      const stepRan = `The project's pre-merge step (\`${commandLine(preMerge)}\`) had already run and passed for commit ${headSha.slice(0, 12)}, so the live site's database and emails may now be ahead of main until this PR merges.`;
      const after = await tracker.getTicket(ticket.id);
      if (!after.ok) {
        unchecked.push(`${ticket.id}: the pre-merge step passed, but the ticket could not be re-read before the merge (${after.problem}) — NOT merged. ${stepRan}`);
        say(ticket, 'unchecked', 'could not re-read the ticket after the pre-merge step; nothing merged');
        return;
      }
      const still = mergeWordDecision({ ticket: after.body, comments: after.body?.comments }, rules);
      if (still.act !== 'merge' || String(still.word?.id) !== String(decision.word.id) || !samePullRequest(still.pr, pr)) {
        const why = statusOf(after.body) !== READY_TO_LAUNCH
          ? `it moved to "${after.body?.status || '?'}" while the pre-merge step ran`
          : still.act !== 'merge'
            ? `${who}'s merge command no longer stands after the pre-merge step (${still.why})`
            : String(still.word?.id) !== String(decision.word.id)
              // A newer word of his arrived meanwhile. It is not acted on in the
              // middle of the old one's pass; the next pass decides on it.
              ? `${who} wrote a newer merge command (comment ${still.word.id}) while the pre-merge step ran; the next pass decides on that one`
              // The step checked this PR's commit, not the newly recorded one.
              : `the ticket's recorded pull request changed to ${still.pr.url} while the pre-merge step ran (the step checked PR #${pr.number}); the next pass decides on the new one`;
        const noteId = await postNote(ticket, [
          `Not merged: ${why}, so PR #${pr.number} was left unmerged and this ticket where it is.`,
          stepRan,
          '(Automatic — relay merge step.)',
        ].join('\n\n'), `the pre-merge step ran but the merge was withheld (${why})`);
        say(ticket, 'skip', `${why} — nothing merged; the step already ran${noteId ? `, said in comment ${noteId}` : ' (note FAILED, see below)'}`);
        return;
      }
      dest = afterMerge(after.body?.description);
    }

    // --squash, never --admin, never any force.
    const merged = gh(squashMergeArgs({ number: pr.number, repo, headSha }));

    // What gh's exit says is not what happened: it exits 0 without a merge
    // sometimes, and non-zero after a squash that DID land (the branch delete
    // failed, or the call dropped after GitHub merged). Read the PR back
    // either way; only MERGED earns the record.
    const after = gh(['pr', 'view', String(pr.number), '--repo', repo, '--json', 'state,mergedAt,baseRefName']);
    let afterJson = null;
    try { afterJson = after.ok ? JSON.parse(after.stdout) : null; } catch { afterJson = null; }
    const state = String(afterJson?.state || '').toUpperCase();
    const stepAlreadyRan = preMerge ? `The project's pre-merge step (\`${commandLine(preMerge)}\`) had ALREADY run and passed before the merge failed, so the live site's database and emails may now be ahead of main. The next pass runs the step again before it tries the merge again.` : '';
    const mergeSaid = merged.ok ? '' : ghSaid(merged);
    if (!merged.ok && state !== 'MERGED') {
      if (!state) {
        // Neither "merged" nor "not merged" is known: nothing is written and
        // his word is untouched; the next pass reads the PR and decides.
        unchecked.push(`${ticket.id}: \`gh pr merge\` failed for PR #${pr.number} (${mergeSaid.split('\n').at(-1) || 'it printed nothing'}) and the PR could not be read back, so whether it merged is unknown — nothing written; the next pass reads it again.${preMerge ? ' The pre-merge step had already run and passed.' : ''}`);
        say(ticket, 'unchecked', `PR #${pr.number}: the merge command failed and the PR could not be read back`);
        return;
      }
      // The reason is the same words every pass (the once-only key); what
      // gh said, which can name a commit or a request id, goes in the note.
      await refuse('the merge command itself failed', [
        `PR #${pr.number} could not be merged: \`gh pr merge\` failed, and GitHub reads the PR as ${state}.`,
        mergeSaid ? `It said:\n\`\`\`\n${mergeSaid}\n\`\`\`` : 'It printed nothing.',
        stepAlreadyRan,
      ].filter(Boolean).join('\n\n'));
      return;
    }
    if (state !== 'MERGED') {
      unchecked.push(`${ticket.id}: \`gh pr merge\` exited 0 but PR #${pr.number} reads back as "${state || 'unreadable'}", not MERGED — nothing recorded on the ticket; the next pass re-decides`);
      say(ticket, 'unchecked', `PR #${pr.number} merge not observed`);
      return;
    }
    const mergedAt = String(afterJson.mergedAt || '').trim() || now();

    // Spent forever, FIRST: if anything after this fails, the one thing that
    // must never happen (a second decision on a merged PR) still cannot.
    const stuck = await markWord(ticket, decision.word.id, `merged PR #${pr.number} at ${mergedAt}`);
    const othersSpent = await spendOtherWords(ticket, decision.word.id, pr.number, mergedAt);
    const body = [
      `Merged: PR #${pr.number} (${pr.url}) squash-merged into ${MAIN_BRANCH} at ${noteTime(mergedAt)}, on your comment ${decision.word.id}.\nBefore the merge GitHub read it as ${gate.reason}${headSha ? `, at commit ${headSha.slice(0, 12)}, and the merge was pinned to that commit` : ''}; the merge asked GitHub to delete the branch.`,
      ...(merged.ok ? [] : [`\`gh pr merge\` itself reported a failure, but GitHub reads the PR as merged, so it is recorded as merged.${mergeSaid ? ` It said:\n\`\`\`\n${mergeSaid}\n\`\`\`` : ''}`]),
      statusOf(dest.status) === 'live' ? `This ticket is now Live (${dest.why}).` : `This ticket goes back to ${dest.status} for the next build pass, because ${dest.why}.`,
      ...(preMerge ? [`The project's pre-merge step (\`${commandLine(preMerge)}\`) passed first.${stepTail ? ' Its last lines of output:' : ' It printed nothing.'}${stepTail ? `\n\`\`\`\n${stepTail}\n\`\`\`` : ''}`] : []),
      '(Automatic — relay merge step.)',
    ].join('\n\n');
    const noteId = await postNote(ticket, body, `PR #${pr.number} MERGED`);
    const moved = (await moveMerged(ticket, pr.number, dest)) === 'moved';
    if (moved) await markDone(ticket, dest);
    const failed = [!moved && 'MOVE FAILED', !noteId && 'note FAILED', !stuck && 'marker UNVERIFIED', !othersSpent && 'other merge words UNSPENT'].filter(Boolean);
    say(ticket, 'merged', `PR #${pr.number} at ${mergedAt}; ticket -> ${dest.status}${failed.length ? ` (${failed.join(', ')}, see below)` : ''} (${dest.why})`);
    await afterMainMoved(ticket, pr.number);
    await checkAhead(ticket.id, pr.number);
  };

  for (const t of ready) {
    // One ticket's crash must not end the pass for the tickets after it.
    try { await decideReady(t); } catch (e) {
      unchecked.push(dryRun
        ? `${t.id}: the relay stopped on this ticket (${e.message}) — not decided this pass`
        : `${t.id}: the relay stopped on this ticket (${e.message}) — it may already have merged, marked or noted part of its work before it stopped; a session should read the ticket and its PR`);
      say(t, 'unchecked', `the relay stopped on this ticket: ${e.message}`);
    }
  }
  for (const t of asked) {
    try { await decideAsked(t); } catch (e) {
      unchecked.push(`${t.id}: the relay stopped on this ticket (${e.message}) — it may already have moved or marked part of its work before it stopped; a session should read the ticket`);
      say(t, 'unchecked', `the relay stopped on this ticket: ${e.message}`);
    }
  }

  if (stalled.length) {
    err(`\n${stalledHeadline(stalled.map((h) => h.kind))} — ${stalled.length} approved merge(s) are not moving:`);
    for (const h of stalled) err(`  - ${h.line}`);
  }
  if (unchecked.length) {
    err(`\nUNCHECKED — ${unchecked.length} step(s) failed and say so:`);
    for (const line of unchecked) err(`  - ${line}`);
  }
  err(`relay done: ${ready.length + asked.length} ticket(s) looked at${dryRun ? ', nothing written (dry run)' : ''}.`);
  return unchecked.length ? 1 : 0;
}
