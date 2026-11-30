/**
 * Claiming a ticket, and handing back one a dead pass left behind, on
 * WaveCenter's own door (WC-285): `claim` and `pass-reconcile`.
 *
 * WHY THIS IS CAREFUL. Claiming is check-then-act: read the status, decide,
 * write. That is safe only with one claimant, so it carries the build
 * lane's rules:
 *
 *   - One claimant: the build lane's runner (scripts/loop_runner.sh) holds a
 *     lock folder, `<logDir>/<slug>-loop-build.lock`, with its pid inside,
 *     and exports LOOP_RUNNER_PID to every pass it starts.
 *   - The claim's write is guarded on the status it read (`ifStatus`), so a
 *     ticket that moved in between is not taken (exit 3).
 *   - A claim made by the runner's own pass writes a claim marker naming the
 *     ticket, BEFORE the status write; the hand-off (`status`, `ask`) clears
 *     it. A session started by hand never writes one, so no pass can take
 *     its ticket back.
 *   - Nothing claims from `Building`, so a pass that dies (killed, out of
 *     time) leaves its ticket there for good. Every pass starts with
 *     `pass-reconcile`: a marked ticket still in `Building` has nothing
 *     working on it (the runner runs one pass at a time, so a new pass means
 *     the last one ended), and it goes back to `Rework` (it has a PR) or
 *     `Queued` (none), guarded on `Building`, with one note. Nothing deleted.
 *
 * The fail-safe direction: a ticket handed back one pass late is visible in
 * the queue; a ticket built twice is silent and costly. So every reading
 * that cannot be taken leaves the ticket alone and says so.
 *
 * WHERE THE MARKER LIVES. `loop-pass-claim.json` beside the checkout's
 * shared git folder (`git rev-parse --git-common-dir`), the same file, with
 * the same four fields (`task`, `skill`, `at`, `pid`), that today's
 * `npm run clickup -- claim` writes and reads. So a switch from one door to
 * the other mid-day strands nothing: either one reads the other's marker.
 * (The runner's lock is the part in `<logDir>`; the marker never was.)
 * Asked of git because the claim runs in the main checkout and the hand-off
 * inside the pass's worktree, where `.git` is a file pointing elsewhere.
 *
 * Written for WaveCenter, talking to the tracker only through its API
 * (scripts/door/tracker.mjs). The options, the lines the loop reads and the
 * exit codes are today's:
 *
 *   claim --task WC-<n>
 *       0 claimed (`Task WC-<n>: "queued" -> "building", ...`); 3 not
 *       Rework/Queued, moved underneath, or its `Waits on:` ticket is still
 *       open; 1 a `Waits on:` ticket could not be read, the marker cannot be
 *       written over, or a write did not stick.
 *   pass-reconcile
 *       0 nothing to do (or a stale marker cleared, or a live claim left
 *       alone); 3 handed one back; 1 a hand-back failed (the marker stays
 *       for the next pass); 2 could not tell (the marker stays).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mountainClock, recordedPr, trailOf } from './read.mjs';
import { CLAIMABLE, QUEUED, REWORK, statusOf } from './statuses.mjs';
import { holdReasons, prerequisiteStates } from './waitsOn.mjs';
import { runStatus, shown } from './move.mjs';
import { stamped } from './write.mjs';

export const CLAIM_COMMANDS = Object.freeze(['claim', 'pass-reconcile']);

export const CLAIM_USAGE = `  claim --task WC-<n>                                  take a Rework/Queued ticket into Building (the build lane)
  pass-reconcile                                       FIRST in every build pass: hand back the ticket a dead pass left in Building`;

/** The marker's file name, shared with today's door. */
export const MARKER_FILE = 'loop-pass-claim.json';
/** The lane whose lock is read, and whose name the marker carries. */
export const BUILD_SKILL = 'loop-build';
const BUILDING = 'building';

const sameId = (a, b) => String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase();

// ── The marker ───────────────────────────────────────────────────────────────

/** The checkout's shared git folder, asked of git from `cwd`; '.git' when git cannot say. */
export function gitCommonDir(cwd = process.cwd()) {
  const r = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' });
  const dir = r.status === 0 ? String(r.stdout || '').trim() : '';
  return dir || join(cwd, '.git');
}

/** The marker file for a shared git folder. */
export const markerFileIn = (commonDir) => join(String(commonDir), MARKER_FILE);

/**
 * The marker as it is on disk: `{ found, record, why }`. A file that is
 * there but cannot be understood is NOT "no claim": it may be the only
 * record of a stranded ticket, so it is `found` with no `record`, and `why`.
 * Reading never invents a claim time: a marker without one has `at: null`.
 */
export function readMarker(file) {
  if (!existsSync(file)) return { found: false, record: null, why: '' };
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { return { found: true, record: null, why: `the marker could not be read (${e.code || e.message})` }; }
  let json;
  try { json = JSON.parse(text); } catch { return { found: true, record: null, why: 'the marker is not valid JSON' }; }
  if (!json || typeof json !== 'object' || !String(json.task ?? '').trim()) return { found: true, record: null, why: 'the marker names no task' };
  const pid = Number(json.pid);
  return {
    found: true,
    why: '',
    record: { task: String(json.task).trim(), skill: String(json.skill ?? ''), at: json.at == null ? null : String(json.at), pid: Number.isFinite(pid) ? pid : null },
  };
}

/** Write the marker for `task`, stamped now. Answers null, or why it could not be written. */
export function writeMarker(file, { task, skill = BUILD_SKILL, pid = process.pid, at = new Date().toISOString() }) {
  try {
    writeFileSync(file, `${JSON.stringify({ task, skill, at, pid }, null, 2)}\n`);
    return null;
  } catch (e) {
    return e.code || e.message;
  }
}

/**
 * The hand-off's half: a verified move of `task` out of Building removes a
 * marker naming it (and nothing else). A marker naming another ticket, or a
 * move into Building, is left as it is. Quietly forgiving on a failed
 * delete: the next reconcile sees the ticket has moved and clears it.
 */
export function clearMarkerFor(passMarker, task, newStatus, err = () => {}) {
  if (!passMarker?.file || statusOf(newStatus) === BUILDING) return false;
  const m = readMarker(passMarker.file);
  if (!m.record || !sameId(m.record.task, task)) return false;
  try { unlinkSync(passMarker.file); } catch { return false; }
  err(`  (pass marker cleared: ${task} was handed on)`);
  return true;
}

// ── The build lane's lock ────────────────────────────────────────────────────

/** The runner's lock folder: `<logDir>/<slug>-loop-build.lock`, `~` meaning the home folder. */
export function lockDirFor({ logDir = '~/loop-logs', project, home = homedir() }) {
  return join(String(logDir).replace(/^~(?=\/|$)/, home), `${project}-${BUILD_SKILL}.lock`);
}

/** Is a process with this pid running? (EPERM: it is, and belongs to someone else.) */
function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

/** This process's parent, its parent, and so on (for a runner started before it exported LOOP_RUNNER_PID). */
export function ancestorPids(start = process.pid) {
  const pids = [];
  let pid = start;
  for (let i = 0; i < 64 && pid > 1; i += 1) {
    const r = spawnSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' });
    const parent = Number(String(r.stdout || '').trim());
    if (r.status !== 0 || !Number.isInteger(parent) || parent <= 0) break;
    pids.push(parent);
    pid = parent;
  }
  return pids;
}

/**
 * What the lock says about this process: `{ dir, state, why }`.
 *
 *   ours        it runs under the runner holding the lock: this is the lane's pass.
 *   held        a live runner holds it and this process is not under it.
 *   free        no lock, or its pid is gone: no runner is running.
 *   unreadable  a lock is there and names no readable pid.
 */
export function readLock(dir, { runnerPid = process.env.LOOP_RUNNER_PID, alive = isAlive, ancestors = ancestorPids } = {}) {
  if (!existsSync(dir)) return { dir, state: 'free', why: 'no build runner holds the lock' };
  let raw = '';
  try { raw = readFileSync(join(dir, 'pid'), 'utf8').trim(); } catch { raw = ''; }
  const pid = Number(raw);
  if (!/^\d+$/.test(raw) || pid <= 0) return { dir, state: 'unreadable', why: 'the build lock exists but names no readable pid' };
  if (!alive(pid)) return { dir, state: 'free', why: `the build lock names pid ${pid}, which is no longer running` };
  if (Number(String(runnerPid ?? '').trim()) === pid || ancestors().includes(pid)) {
    return { dir, state: 'ours', why: `this pass runs under the build runner (pid ${pid})` };
  }
  return { dir, state: 'held', why: `a build runner (pid ${pid}) is running and this session is not under it` };
}

// ── The decisions, apart from the doing ──────────────────────────────────────

/**
 * Why a runner pass's claim may NOT write its marker over the one there, or
 * null when it may: only when there is none, it names this same ticket, or
 * it names one known to have left Building. `markedStatus` is that ticket's
 * status now, '' when it could not be read.
 */
export function markerBlocksClaim({ marker, task, markedStatus }) {
  if (!marker?.found) return null;
  if (!marker.record) return `the claim marker cannot be read (${marker.why || 'no reason given'}), and it may be the only record of a ticket a dead pass left in Building`;
  const marked = marker.record.task;
  if (sameId(marked, task)) return null;
  if (!markedStatus) return `the claim marker names ${marked}, whose status could not be read, so it may still be stranded in Building`;
  if (statusOf(markedStatus) === BUILDING) return `the claim marker names ${marked}, still in Building: the pass that claimed it never handed it on, and pass-reconcile has not put it back`;
  return null;
}

/**
 * What `pass-reconcile` does: `{ action, task?, reason }`.
 *
 *   nothing     no marker: the last pass handed its ticket on.
 *   unreadable  the marker, the lock or the ticket's status could not be read.
 *   in-flight   a runner is running and this is not its pass: the marked
 *               ticket may be the one it is building. Left alone.
 *   resolved    the ticket has left Building: the marker is stale.
 *   handback    still in Building, and the pass that claimed it is gone.
 *
 * `status` is the marked ticket's status ('' unread); it is not needed, and
 * not read, for the first four.
 */
export function reconcileDecision({ marker, lock, status }) {
  if (!marker?.found) return { action: 'nothing', reason: 'no pass left a claim behind' };
  if (!marker.record) return { action: 'unreadable', reason: marker.why || 'the marker could not be understood' };
  const task = marker.record.task;
  if (!lock || lock.state === 'unreadable') {
    return { action: 'unreadable', task, reason: `${lock ? lock.why : 'the build lock was not read'}, so whether ${task}'s pass is still running cannot be told` };
  }
  if (lock.state === 'held') return { action: 'in-flight', task, reason: `${lock.why}, and ${task} may be the ticket it is building` };
  const now = statusOf(status);
  if (!now) return { action: 'unreadable', task, reason: `the status of ${task} could not be read, so nothing was moved` };
  if (now !== BUILDING) return { action: 'resolved', task, reason: `${task} is "${now}" — the pass handed it on` };
  return { action: 'handback', task, reason: `${task} is still "Building" and the pass that claimed it is gone — nothing claims from Building, so it would sit there forever` };
}

/** The one line `pass-reconcile` prints (today's wording, which the runner log is read for). */
export function reconcileMessage(decision, destination = '') {
  switch (decision.action) {
    case 'nothing': return 'No claim was left behind by the previous pass.';
    case 'resolved': return `Cleared a stale claim marker — ${decision.reason}.`;
    case 'unreadable': return `COULD NOT TELL: ${decision.reason}. Nothing was moved; the marker is left in place.`;
    case 'in-flight': return `LEFT ALONE — ${decision.reason}. The claim stands.`;
    case 'handback': return `THE PREVIOUS PASS DROPPED ITS TICKET — ${decision.reason}. Handed back to ${destination || 'the claim line'}.`;
    default: return `Unrecognised reconcile action "${decision.action}" — nothing was done.`;
  }
}

/** 0 the deck is as it should be; 2 could not tell; 3 handed one back; 1 a hand-back failed. */
export function reconcileExitCode(action, ok = true) {
  if (action === 'unreadable') return 2;
  if (action === 'handback') return ok ? 3 : 1;
  return 0;
}

/**
 * Where a dead pass's ticket goes. A recorded PR means a branch and pushed
 * work: Rework, to finish that PR. None: Queued, to build afresh. Comments
 * that could not be read cannot rule a PR out, so: Rework, which loses nothing.
 */
export function handbackDestination(hasPr) {
  if (hasPr === true) return { status: REWORK, why: 'it already has a pull request, so the next pass finishes that one' };
  if (hasPr === false) return { status: QUEUED, why: 'no pull request was recorded on it' };
  return { status: REWORK, why: 'its comments could not be read, so a recorded pull request cannot be ruled out' };
}

/** A pass makes its worktree minutes after its claim; a wider window catches other passes' work. */
export const WORKTREE_WINDOW_MS = 20 * 60 * 1000;
const WORKTREE_SLACK_MS = 5 * 60 * 1000;

/** The worktrees that look like the dead pass's: made around its claim, on a branch never pushed. A guess; nothing is deleted on it. */
export function leftoverWorktrees(worktrees, claimedMs) {
  if (!Number.isFinite(claimedMs)) return [];
  return (worktrees ?? []).filter((w) => Number.isFinite(w.createdMs)
    && w.createdMs >= claimedMs - WORKTREE_SLACK_MS && w.createdMs <= claimedMs + WORKTREE_WINDOW_MS && !w.pushed);
}

/** The one note on a handed-back ticket. `when` is the claim time in Mountain time, or ''. */
export function handbackNote({ when, destination, leftovers = [], unlisted = '' }) {
  const to = shown(destination.status);
  const lines = [
    `Put back in ${to}: the build pass that claimed this ticket${when ? ` at ${when} MT` : ''} ended without handing it on, so it sat in Building with nothing building it.`,
    `Why ${to}: ${destination.why}.`,
  ];
  if (unlisted) lines.push(`The worktrees could not be listed (${unlisted}), so any left over from that pass are not named here.`);
  else if (leftovers.length) {
    lines.push('Left over from that pass, maybe (made around the claim, never pushed):');
    for (const w of leftovers) lines.push(`- worktree ${w.path}, branch ${w.branch || '(detached)'}${w.dirty ? ', with uncommitted edits' : ''}`);
  } else lines.push('No unpushed worktree from around the claim time was found.');
  lines.push('Nothing was deleted: no worktree, no branch. (Automatic: npm run wavecenter -- pass-reconcile, the next loop-build pass.)');
  return lines.join('\n');
}

/** Every linked worktree of the checkout at `cwd`: `{ worktrees }` or `{ problem }`. */
export function listWorktrees(cwd = process.cwd()) {
  const git = (args, at = cwd) => spawnSync('git', args, { cwd: at, encoding: 'utf8' });
  const r = git(['worktree', 'list', '--porcelain']);
  if (r.status !== 0) return { problem: String(r.stderr || '').trim().slice(0, 200) || 'git worktree list failed', worktrees: [] };
  const entries = String(r.stdout).split(/\n\n+/).map((block) => {
    const e = {};
    for (const line of block.split('\n')) {
      if (line.startsWith('worktree ')) e.path = line.slice('worktree '.length);
      else if (line.startsWith('branch ')) e.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '');
    }
    return e;
  }).filter((e) => e.path);
  // The first one is the main checkout, never a pass's worktree.
  const worktrees = entries.slice(1).map((e) => {
    let createdMs = NaN;
    try { const st = statSync(join(e.path, '.git')); createdMs = st.birthtimeMs || st.mtimeMs; } catch { /* gone */ }
    const pushed = Boolean(e.branch) && git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${e.branch}`]).status === 0;
    const st = git(['status', '--porcelain'], e.path);
    return { path: e.path, branch: e.branch || '', createdMs, pushed, dirty: st.status === 0 && String(st.stdout).trim() !== '' };
  });
  return { worktrees };
}

// ── The commands ─────────────────────────────────────────────────────────────

/**
 * `claim`. `passMarker` is `{ file }`; `lock` is readLock's answer.
 * The order matters: every refusal before any write; the marker before the
 * status write (a pass that dies in between leaves a marker naming the
 * ticket it was taking); a claim refused at its guard clears the marker it
 * wrote (the ticket went to someone else, whose claim no pass may take back).
 */
export async function runClaim({ id, tracker, passMarker, lock, out, err }) {
  const seen = await tracker.getTicket(id);
  if (!seen.ok) { err(`could not read ${id}: ${seen.problem}. Nothing was written.`); return 1; }
  const now = statusOf(seen.body);
  if (!CLAIMABLE.includes(now)) {
    err(`NOT claimed: "${id}" is "${seen.body?.status || '?'}", which loop-build may not claim.`);
    err(`Claimable statuses, in drain order: ${CLAIMABLE.map(shown).join(', ')}. Take the next task.`);
    return 3;
  }
  const states = await prerequisiteStates(tracker, [seen.body]);
  const held = holdReasons(seen.body, (each) => states.get(each));
  if (held.reasons.length) {
    err(`NOT claimed: "${id}" ${held.reasons.join('; ')}. Nothing was written.${held.unreadable ? '' : ' Take the next task.'}`);
    return held.unreadable ? 1 : 3;
  }

  let wrote = false;
  if (lock?.state === 'ours') {
    const existing = readMarker(passMarker.file);
    let markedStatus = '';
    if (existing.record && !sameId(existing.record.task, id)) {
      const marked = await tracker.getTicket(existing.record.task);
      if (marked.ok) markedStatus = statusOf(marked.body);
    }
    const blocked = markerBlocksClaim({ marker: existing, task: id, markedStatus });
    if (blocked) {
      err(`NOT claimed: ${blocked}. Nothing was written.`);
      err('Stop this pass: run `npm run wavecenter -- pass-reconcile` and fix what it reports first, or a person clears the marker. Claiming now would lose that ticket for good.');
      return 1;
    }
    const failed = writeMarker(passMarker.file, { task: id });
    if (failed) err(`  (WARNING: the pass marker could not be written (${failed}). If this pass dies, its ticket strands in Building.)`);
    else { wrote = true; err(`  (pass marker written for ${id}: the next ${BUILD_SKILL} pass hands it back if this one does not finish)`); }
  } else {
    err(`  (no pass marker: ${lock?.why ?? 'the build lock was not read'}, so this is not a build runner's pass)`);
  }

  err(`claiming ${id} out of "${seen.body.status}" (guarded on that exact status)`);
  const code = await runStatus({ id, status: BUILDING, ifStatus: now, tracker, out, err });
  if (code === 3 && wrote) {
    const m = readMarker(passMarker.file);
    if (m.record && sameId(m.record.task, id)) {
      try {
        unlinkSync(passMarker.file);
        err(`  (pass marker cleared: the claim of ${id} was refused, so this pass holds nothing)`);
      } catch (e) {
        err(`  (WARNING: the pass marker for the refused claim of ${id} could not be cleared (${e.code || e.message}). The next pass may hand that ticket back while someone else builds it: remove ${passMarker.file}.)`);
      }
    }
  }
  return code;
}

/**
 * `pass-reconcile`: run ONCE, first, before the pass claims (after, the
 * marker is the pass's own). `worktrees()` answers listWorktrees's shape;
 * `clock(iso)` writes a time in Mountain time.
 */
export async function runPassReconcile({ tracker, passMarker, lock, worktrees = listWorktrees, clock = mountainClock, out, err }) {
  const marker = readMarker(passMarker.file);
  err(`build lock ${lock.dir}: ${lock.state} (${lock.why})`);

  let ticket = null;
  let status = '';
  const seatOk = marker.record && (lock.state === 'ours' || lock.state === 'free');
  if (seatOk) {
    // An unread status is NOT a hand-back: moving a ticket on a reading not
    // taken is how a live build gets pulled out from under its pass.
    const read = await tracker.getTicket(marker.record.task);
    if (read.ok) { ticket = read.body; status = statusOf(ticket); }
    else err(`  could not read ${marker.record.task}: ${read.problem}`);
  }
  const decision = reconcileDecision({ marker, lock, status });
  let ok = true;
  let destination = '';

  const removeMarker = () => { try { unlinkSync(passMarker.file); } catch { /* it reads as resolved next pass */ } };

  if (decision.action === 'handback') {
    const task = decision.task;
    const dest = handbackDestination(Array.isArray(ticket?.comments) ? Boolean(recordedPr(trailOf(ticket))) : null);
    destination = shown(dest.status);
    // Guarded on Building: a ticket that moved since the read is not moved again.
    const moved = await tracker.changeTicket(task, { status: dest.status, assignee: null, ifStatus: BUILDING });
    const back = moved.ok ? await tracker.getTicket(task) : null;
    const now = back?.ok ? statusOf(back.body) : '';
    if (!moved.ok || !back.ok || now !== dest.status) {
      ok = false;
      const why = moved.status === 409 ? 'it moved underneath this pass'
        : !moved.ok ? moved.problem
          : !back.ok ? `it could not be read back: ${back.problem}`
            : `it reads back "${now || '?'}"`;
      err(`  ${task}: NOT moved (${why}). The marker stays, so the next pass tries again.`);
    } else {
      const listed = worktrees();
      if (listed.problem) err(`  the worktrees could not be listed (${listed.problem}); the note says so`);
      const claimedMs = Date.parse(marker.record.at ?? '');
      const text = handbackNote({
        when: Number.isFinite(claimedMs) ? clock(marker.record.at) : '',
        destination: dest,
        leftovers: leftoverWorktrees(listed.worktrees, claimedMs),
        unlisted: listed.problem || '',
      });
      const posted = await tracker.postComment(task, stamped(text));
      const noteId = posted.ok ? posted.body?.id : null;
      const again = noteId != null ? await tracker.getTicket(task) : null;
      const landed = again?.ok && (again.body?.comments ?? []).some((c) => String(c?.id) === String(noteId) && String(c?.body ?? '').trim());
      if (!landed) {
        // The move stuck, so the marker is spent; the missing note is the failure.
        const why = !posted.ok ? posted.problem : noteId == null ? 'the tracker answered without its id' : !again.ok ? again.problem : `comment ${noteId} not found on read-back`;
        err(`  ${task}: moved to ${destination}, but its note did NOT save (${why}).`);
        removeMarker();
        out(reconcileMessage(decision, destination));
        return 1;
      }
      err(`  ${task}: note ${noteId} read back`);
    }
  }

  // Removed for every outcome that settled it, kept for every one that did
  // not: a failure is retried next pass, an unreadable marker stays for a person.
  if (decision.action === 'resolved' || (decision.action === 'handback' && ok)) removeMarker();
  out(reconcileMessage(decision, destination));
  return reconcileExitCode(decision.action, ok);
}
