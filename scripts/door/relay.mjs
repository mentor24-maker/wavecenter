/**
 * WaveCenter's own merge lane, first slice (WC-290): `relay --dry-run`.
 *
 * WHY (Dane on WC-278, 11/28, choosing A): WaveCenter writes its own merge
 * lane, through the tracker's API like the rest of its door, never a copy
 * of Spirality's code (Dane on WC-269). This first slice reads and decides
 * but writes nothing, so every gate can be checked against the live queue
 * before anything merges. Without `--dry-run` it refuses (exit 2), so
 * nothing can merge from here.
 *
 * For every `Ready to launch` and `Needs your input` ticket it prints one
 * line, tab separated, the shape the old relay's log has:
 *
 *   <id>  <status>  <outcome>  <why> "<name>"
 *
 * The outcomes this slice prints:
 *   nothing              no merge word of Dane's to act on (or a Needs your
 *                        input ticket: the hand-back is WC-293's)
 *   would-merge          every gate holds
 *   would-refuse         his word stands but a gate fails (the gate named);
 *                        a conflicting PR's line adds that its catch-up
 *                        ticket filing is not here yet (WC-306)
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
 *   unchecked            something could not be read; listed again at the
 *                        end, and the exit is 1
 *
 * The gates, in order: the ticket is in Ready to launch; Dane's own comment
 * (his user id, not a loop's note) is one of `mergePhrases` and is not
 * already spent (a merged marker under it); the newest review verdict is a
 * PASS and his word is newer than it; a `PR opened:` line names a pull
 * request in this repository; GitHub reads that PR as open, not a draft,
 * conflict-free, green and current; and the ticket is still in Ready to
 * launch when it is read again just before the decision.
 *
 * Talks to the tracker only through scripts/door/tracker.mjs, and to GitHub
 * only through `gh`. Nothing here comes from the old copy of Spirality's code.
 */
import { spawnSync } from 'node:child_process';
import { NEEDS_YOUR_INPUT, READY_TO_LAUNCH, byPriorityThenAge, statusOf } from './statuses.mjs';
import { isLoopComment, isMergeWord, newestFirst, recordedPullRequest, unescaped } from './waiting.mjs';

export const RELAY_COMMANDS = Object.freeze(['relay']);

export const RELAY_USAGE = '  relay --dry-run';

/** The slice that makes the relay merge (WC-291). */
export const NEXT_SLICE_TICKET = 'WC-291';

/** What `gh pr view` is asked for. */
export const PR_FIELDS = Object.freeze([
  'state', 'isDraft', 'mergeable', 'mergeStateStatus', 'statusCheckRollup',
  'url', 'headRefOid', 'number', 'headRefName', 'baseRefName', 'mergedAt',
  'reviewDecision',
]);

/** The catch-up ticket filing for a conflicting PR (not on this door yet). */
export const CONFLICT_SLICE_TICKET = 'WC-306';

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
export function mergeWordDecision({ ticket, comments }, { operatorId, mergeWords = [], loopTags = [] }) {
  const status = statusOf(ticket);
  if (status !== READY_TO_LAUNCH) return { act: 'nothing', why: `status is "${ticket?.status}", not Ready to launch` };
  if (!Array.isArray(comments)) return { act: 'unreadable', why: 'the tracker gave the ticket without its comments, so whether Dane said merge is unknown' };
  const all = comments;
  const top = all.filter((c) => c && c.parent == null);
  const repliesTo = (id) => all.filter((c) => c && c.parent != null && String(c.parent) === String(id));

  // No operator named, or a comment with no author: Number(null) is 0 for
  // both, which would read a nameless comment as his word.
  if (operatorId == null || String(operatorId).trim() === '') return { act: 'unreadable', why: 'spirality.project.json names no operator, so whose word is a merge word is unknown' };
  const word = newestFirst(top).find((c) => c.author != null && String(c.author).trim() !== ''
    && Number(c.author) === Number(operatorId)
    && !isLoopComment(c.body, loopTags) && isMergeWord(c.body, mergeWords)
    && newestMarker(repliesTo(c.id))?.kind !== 'spent');
  if (!word) return { act: 'nothing', why: 'no unhandled merge command from the operator' };

  const marker = newestMarker(repliesTo(word.id));
  const prior = marker?.kind === 'refused' ? marker.reason : null;
  const refuse = (why) => ({ act: 'refuse', why, word, prior });

  const verdict = newestFirst(top).find((c) => REVIEW_VERDICT.test(String(c.body ?? '')));
  if (!verdict) return refuse('no review verdict on this ticket — loop-review has not passed it');
  if (!REVIEW_PASSED.test(String(verdict.body ?? ''))) return refuse('the most recent review verdict is not a PASS');
  const passedAt = timeOf(verdict);
  if (timeOf(word) < passedAt) return refuse('the merge command predates the current review verdict — it authorized an earlier round');
  const pr = recordedPullRequest(top);
  if (!pr) return refuse('no "PR opened:" comment on this ticket — nothing to merge');
  return { act: 'merge', why: `authorized by comment ${word.id}`, word, prior, pr, passedAt };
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
 * Was PR #n's merge recorded in an EARLIER round? True when a merge record
 * for it is on the ticket and a review verdict is newer than that record:
 * the ticket went back for its next slice and was reviewed again, so its
 * newest `PR opened:` line naming the old PR means the new PR was never
 * recorded, not that this round's work is live.
 */
export function mergedInEarlierRound(comments, n) {
  const all = newestFirst((comments ?? []).filter((c) => c && c.parent == null));
  const record = all.find((c) => isMergeRecord(c.body, n));
  if (!record) return false;
  const verdict = all.find((c) => REVIEW_VERDICT.test(String(c.body ?? '')));
  return Boolean(verdict) && timeOf(verdict) > timeOf(record);
}

/** The "would finish" line for a merged PR, worded as the old relay's log has it. */
function finishLine(n, mergedAt, dest, withWord) {
  const said = withWord ? (mergedAt ? ` (at ${mergedAt})` : '') : ' with no merge word here';
  return `PR #${n} is already merged${said}; would move the ticket to "${dest.status}" because ${dest.why}, then record it and tell in-flight tickets main moved`;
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

// ── The pass ───────────────────────────────────────────────────────────────

/**
 * `relay`. `dryRun` must be true in this slice; anything else refuses
 * before the tracker is asked anything. `gh(args)` answers `{ ok, stdout,
 * stderr }`. Exit 0 every ticket decided, 1 something could not be read,
 * 2 not a dry run.
 */
export async function runRelay({ dryRun, tracker, door, out, err, gh = runGh }) {
  if (!dryRun) {
    err(`relay: not built yet: ${NEXT_SLICE_TICKET} — this slice of WaveCenter's own merge lane only does a dry run, so nothing was read or written. Run \`npm run wavecenter -- relay --dry-run\`; the merges still run through \`npm run clickup -- relay\`.`);
    return 2;
  }
  if (!door.project) { err('relay: spirality.project.json names no projectSlug.'); return 1; }
  const list = await tracker.listTickets(door.project, { open: true });
  if (!list.ok || !Array.isArray(list.body?.tickets)) {
    err(`relay: could not read the queue: ${list.problem ?? 'the tracker answered without a ticket list.'}`);
    return 1;
  }
  const ready = list.body.tickets.filter((t) => statusOf(t) === READY_TO_LAUNCH).sort(byPriorityThenAge);
  const asked = list.body.tickets.filter((t) => statusOf(t) === NEEDS_YOUR_INPUT).sort(byPriorityThenAge);
  err(`relay — DRY RUN, nothing will be written: ${ready.length} "Ready to launch", ${asked.length} "Needs your input" in list ${door.queueList}`);

  const unchecked = [];
  const say = (t, outcome, detail) => out(relayLine(t, outcome, detail));
  const rules = { operatorId: door.operatorId, mergeWords: door.mergeWords, loopTags: door.loopTags };
  const repo = String(door.githubRepo ?? '');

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
    say(ticket, 'would-finish-merged', finishLine(pr.number, String(prJson.mergedAt || '').trim(), afterMerge(ticket.description), false));
  };

  const decideReady = async (listed) => {
    const read = await tracker.getTicket(listed.id);
    if (!read.ok) {
      unchecked.push(`${listed.id}: could not read the ticket and its comments (${read.problem}) — not decided this pass`);
      say(listed, 'unchecked', 'could not read the ticket');
      return;
    }
    const ticket = read.body;
    const decision = mergeWordDecision({ ticket, comments: ticket.comments }, rules);
    const refuse = (why) => {
      if (decision.prior === why) say(ticket, 'refused-quiet', `${why} (already said; nothing posted)`);
      else say(ticket, 'would-refuse', why);
    };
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
    if (decision.act === 'refuse') { refuse(decision.why); return; }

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
    const gate = githubGate(prJson);
    if (gate.action === 'wait') { say(ticket, 'waiting', `PR #${pr.number}: ${gate.reason}`); return; }
    if (gate.action === 'update-branch') { say(ticket, 'would-update-branch', `PR #${pr.number}: ${gate.reason}`); return; }
    if (gate.action === 'refuse' && String(prJson.state || '').toUpperCase() === 'MERGED') {
      const mergedAt = String(prJson.mergedAt || '').trim();
      const mergedMs = Date.parse(mergedAt);
      if (Number.isFinite(mergedMs) && decision.passedAt > 0 && mergedMs < decision.passedAt) {
        say(ticket, 'stale-merged', `PR #${pr.number} merged at ${mergedAt}, before the newest PASS verdict, so it belongs to an earlier round — refused as before`);
        return;
      }
      say(ticket, 'would-finish-merged', finishLine(pr.number, mergedAt, afterMerge(ticket.description), true));
      return;
    }
    if (gate.action === 'refuse') { refuse(gate.reason); return; }
    // A conflict is refused the same way, but the old relay also files a
    // catch-up ticket for it; that filing is WC-306's, so the line says so
    // rather than claiming the old relay's outcome.
    if (gate.action === 'conflict') {
      say(ticket, decision.prior === gate.reason ? 'refused-quiet' : 'would-refuse', `PR #${pr.number}: ${gate.reason} — the catch-up ticket filing is not on WaveCenter's own door yet (${CONFLICT_SLICE_TICKET}); the old relay still files it`);
      return;
    }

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
    const dest = afterMerge(again.body.description);
    const preMerge = door.preMergeCommand;
    const step = preMerge && (!Array.isArray(preMerge) || preMerge.length)
      ? `would first run the pre-merge step \`${commandLine(preMerge)}\` for ${String(prJson.headRefOid || '').slice(0, 12) || 'an unknown commit'} (not run in a dry run), then merge `
      : 'would merge ';
    say(ticket, 'would-merge', `${step}PR #${pr.number} (${gate.reason}); then "${dest.status}" because ${dest.why}`);
  };

  for (const t of ready) {
    // One ticket's crash must not end the pass for the tickets after it.
    try { await decideReady(t); } catch (e) {
      unchecked.push(`${t.id}: the relay stopped on this ticket (${e.message}) — nothing more was decided for it`);
      say(t, 'unchecked', `the relay stopped on this ticket: ${e.message}`);
    }
  }
  for (const t of asked) {
    say(t, 'nothing', 'the hand-back on his answer is not on WaveCenter\'s own door yet (WC-293) — the old relay still carries it out');
  }

  if (unchecked.length) {
    err(`\nUNCHECKED — ${unchecked.length} step(s) failed and say so:`);
    for (const line of unchecked) err(`  - ${line}`);
  }
  err(`relay done: ${ready.length + asked.length} ticket(s) looked at, nothing written (dry run).`);
  return unchecked.length ? 1 : 0;
}
