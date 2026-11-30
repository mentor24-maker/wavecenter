/**
 * `queue` and `waiting` on WaveCenter's own door (WC-280): the two
 * read-only commands the lanes use to pick their work and to check whether
 * a ticket is really Dane's. They print the lines today's
 * `npm run clickup -- queue` and `waiting` print, with the same exit codes,
 * so the later switch of the skills is a change of one word.
 *
 *   queue [--claimable | --status S]
 *       one line per open ticket: id, status, priority, created, name, tab
 *       separated. --claimable: every Rework ticket oldest first, then
 *       Queued by priority then oldest, leaving out (with a `skipped` line
 *       on stderr) any whose `Waits on:` line names a ticket still open or
 *       one that cannot be read (waitsOn.mjs).
 *   waiting [--task WC-<n>]
 *       one line per ticket with the verdict (waiting.mjs); without --task,
 *       every open ticket in Dane's two statuses. Exit 0 nothing of his,
 *       3 something is his, 1 could not tell.
 *
 * Nothing here writes to the tracker. GitHub is asked only for a ticket in
 * Dane's two statuses, for the state of its recorded pull request.
 */
import { spawnSync } from 'node:child_process';
import { buildOrder, byPriorityThenAge, isDanes, statusOf } from './statuses.mjs';
import { holdReasons, prerequisiteStates } from './waitsOn.mjs';
import { CANNOT_TELL, WAITING, exitCodeFor, isLoopComment, newestFirst, prLabel, recordedPullRequest, sweepSummary, verdictLine, waitingVerdict } from './waiting.mjs';
import { mountainClock, seatNames } from './read.mjs';

export const QUEUE_COMMANDS = Object.freeze(['queue', 'waiting']);

export const QUEUE_USAGE = `  queue [--claimable | --status S]
  waiting [--task WC-<n>]`;

/** The open tickets in the project, or `{ problem }`. */
async function openTickets(tracker, door) {
  if (!door.project) return { problem: 'spirality.project.json names no projectSlug.' };
  const read = await tracker.listTickets(door.project, { open: true });
  if (!read.ok) return { problem: read.problem };
  if (!Array.isArray(read.body?.tickets)) return { problem: 'the tracker answered without a ticket list.' };
  return { tickets: read.body.tickets };
}

/** One ticket's queue line. */
export function queueLine(t) {
  const ms = Date.parse(t.createdAt ?? '');
  const created = Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '?';
  return [t.id, t.status ?? '?', t.priority || 'none', created, t.name].join('\t');
}

/** `queue`. `status` is the --status value, or undefined. */
export async function runQueue({ claimable, status, tracker, door, out, err }) {
  const open = await openTickets(tracker, door);
  if (open.problem) { err(`queue: could not read the queue: ${open.problem}`); return 1; }
  let wanted;
  if (claimable) {
    // A ticket on the open list is open; any other one a Waits on: line
    // names is read on its own, so a closed or unreadable one is told apart.
    const ordered = buildOrder(open.tickets);
    const states = await prerequisiteStates(tracker, ordered, open.tickets.map((t) => t.id));
    wanted = ordered.filter((t) => {
      const held = holdReasons(t, (id) => states.get(id));
      if (held.reasons.length) err(`skipped ${t.id}: ${held.reasons.join('; ')}`);
      return !held.reasons.length;
    });
  } else {
    wanted = (status ? open.tickets.filter((t) => statusOf(t) === String(status).trim().toLowerCase()) : open.tickets.slice()).sort(byPriorityThenAge);
  }
  for (const t of wanted) out(queueLine(t));
  const scope = claimable ? ' claimable by loop-build (rework then queued)' : (status ? ` with status "${status}"` : '');
  err(`${wanted.length} task(s)${scope} in list ${door.queueList} (first line is the one to take)`);
  if (claimable && wanted.length) err(`  claim it: npm run wavecenter -- claim --task ${wanted[0].id}`);
  return 0;
}

/**
 * A recorded pull request's state on GitHub, `{ number, state }`, state
 * null when it could not be read or the PR is in another repository. A
 * failed read is never a guess.
 */
export function githubPrState(found, repo) {
  if (!found) return null;
  if (!repo || `${found.owner}/${found.repo}`.toLowerCase() !== String(repo).toLowerCase()) return { number: found.number, state: null };
  const view = spawnSync('gh', ['pr', 'view', String(found.number), '--repo', repo, '--json', 'state'], { encoding: 'utf8' });
  if (view.status !== 0) return { number: found.number, state: null };
  try { return { number: found.number, state: String(JSON.parse(view.stdout).state || '') || null }; } catch { return { number: found.number, state: null }; }
}

/** `waiting`. `id` is the --task ticket, or undefined for every ticket in Dane's two statuses. */
export async function runWaiting({ id, tracker, door, out, err, prState = githubPrState }) {
  const rules = { operatorId: door.operatorId, operatorName: door.operatorName, mergeWords: door.mergeWords, loopTags: door.loopTags };
  let ids;
  if (id) ids = [id];
  else {
    const open = await openTickets(tracker, door);
    if (open.problem) { err(`waiting: could not read the queue: ${open.problem}`); return 1; }
    ids = open.tickets.filter((t) => isDanes(t)).map((t) => t.id);
  }
  const nameOf = seatNames(tracker);
  const verdicts = [];
  for (const each of ids) {
    const read = await tracker.getTicket(each);
    if (!read.ok) err(`waiting: could not read ${each}: ${read.problem}`);
    const ticket = read.ok ? read.body : null;
    const comments = ticket && Array.isArray(ticket.comments) ? ticket.comments.filter((c) => c && c.parent == null) : null;
    const status = ticket ? statusOf(ticket) || '?' : '?';
    const recorded = comments ? recordedPullRequest(comments) : null;
    // GitHub is asked only in his two statuses; a machine status settles it.
    const pr = isDanes(status) && recorded ? prState(recorded, door.githubRepo) : null;
    const prText = !isDanes(status) && recorded ? `PR #${recorded.number} not checked (machine status)` : prLabel(pr);
    const result = waitingVerdict({ ticket, comments, pr }, rules);
    verdicts.push(result.verdict);
    const newest = comments ? newestFirst(comments)[0] : null;
    const lastWord = !comments ? '(unreadable)'
      : newest ? `${isLoopComment(newest.body, door.loopTags) ? 'a loop' : (await nameOf(newest.author) ?? '?')} ${mountainClock(newest.createdAt)} MT`
        : '(no comments)';
    const assigned = result.facts.assignedToHim ? door.operatorName : `not ${door.operatorName}`;
    out(`${ticket?.id ?? each}\t${status}\tassigned: ${assigned}\tlast word: ${lastWord}\t${prText}\t${verdictLine(result, door.operatorName)}\t${ticket?.name ?? '?'}`);
  }
  err(sweepSummary({
    checked: ids.length,
    waiting: verdicts.filter((v) => v === WAITING).length,
    cannotTell: verdicts.filter((v) => v === CANNOT_TELL).length,
    lists: id ? [] : [`list ${door.queueList}`],
  }, door.operatorName));
  return exitCodeFor(verdicts);
}
