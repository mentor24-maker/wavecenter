/**
 * "Is this ticket really waiting on Dane?", for WaveCenter's own door
 * (WC-280). Pure: no network, no clock, no writes. queue.mjs does the reads
 * (the ticket, its comments, and in Dane's two statuses the recorded pull
 * request's state on GitHub) and hands the facts in.
 *
 * WHY: an agent once told Dane seventeen tickets waited on his merge word
 * when eleven already carried it, and once that a decision waited on him an
 * hour after he had answered it. Each time the true answer was one read
 * away. So the answer comes from live facts, never an impression, and a
 * fact that could not be read gives "cannot tell", never a guess.
 *
 * The rule, in order:
 *
 *   1. His own comment is the newest one: a machine owes the next move,
 *      whatever the status says. Not waiting.
 *   2. A machine status (anything but his two): not waiting.
 *   3. `Ready to launch` whose pull request is already merged or closed:
 *      not waiting (the merge word is all that status asks of him).
 *   4. `Ready to launch` where his merge word still stands (his own
 *      comment, one of the project's merge words, newer than the newest
 *      review verdict, which passed): the relay owes the merge. Not waiting.
 *   5. His status and he is assigned: WAITING on him.
 *   6. His status but not assigned: a half-finished hand-off. Cannot tell.
 *
 * "His own comment" means his seat AND not a loop's writing: the loops post
 * some notes under his seat, so the seat alone is not who wrote it. A loop's
 * note ends with a `[machine]` line, or (older ones) starts with a loop's
 * tag like `[bus-relay]` or `[CC-wavecenter]`.
 */
import { DANES_STATUSES, READY_TO_LAUNCH, statusOf } from './statuses.mjs';

export const WAITING = 'WAITING';
export const NOT_WAITING = 'NOT_WAITING';
export const CANNOT_TELL = 'CANNOT_TELL';

/** Tags older loop notes start with, the same in every project. */
const SHARED_LOOP_TAGS = Object.freeze(['[Antigravity]', '[CC-pulse]', '[auto-merge]', '[bus-relay]']);
const LOOP_TAG = /^\[\s*(cc-[a-z0-9-]+|ag-[a-z0-9-]+|antigravity|cx-[a-z0-9-]+|cr-[a-z0-9-]+|bus-relay|auto-merge|reconciler)\b[^\]]*\]/i;

/** The text with markdown's backslash escapes undone (`\[machine\]` reads as `[machine]`). */
export const unescaped = (text) => String(text ?? '').replace(/\\([[\]()*_`~#!>+\-.])/g, '$1');

/** Was this comment written by a loop? `extraTags` are the project's own older tags. */
export function isLoopComment(text, extraTags = []) {
  const s = unescaped(text);
  if (!s.trim()) return false;
  const lines = s.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines[lines.length - 1].startsWith('[machine]')) return true;
  const head = s.trimStart();
  if ([...extraTags, ...SHARED_LOOP_TAGS].some((tag) => tag && head.startsWith(tag))) return true;
  return LOOP_TAG.test(head);
}

/**
 * A comment as an instruction is compared: editor formatting taken off
 * (code fences, backticks, emphasis, invisible characters, dash variants),
 * lower case, single spaces, no closing full stop or exclamation mark.
 * "**Merge!**" and "merge" are the same word; "merge it now" is not "merge".
 */
export function asInstruction(text) {
  return String(text ?? '')
    .replace(/^[ \t]*```[^\n`]*\n?/gm, '')
    .replace(/^[ \t]*```[ \t]*$/gm, '')
    .replace(/`/g, '')
    .replace(/[\u200B-\u200F\u2028\u2029\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\*\*|__|~~/g, '')
    .replace(/[*_]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!\s]+$/g, '');
}

/** Is the whole comment one of the merge words? */
export function isMergeWord(text, mergeWords) {
  const said = asInstruction(text);
  return Boolean(said) && mergeWords.map(asInstruction).filter(Boolean).includes(said);
}

const REVIEW_VERDICT = /^\s*REVIEW\s*:?\s*(?:PASSED|SENT BACK)\b/im;
const REVIEW_PASSED = /^\s*REVIEW\s*:?\s*PASSED\b/im;
/**
 * May this ticket go to `Ready to launch`? Only when its newest review
 * verdict is a PASS (WC-283: `ask` reads this before it hands Dane a merge).
 * Answers `{ ok: true, verdict }` or `{ ok: false, why }`.
 */
export function reviewGate(comments) {
  const verdict = newestFirst(comments).find((c) => REVIEW_VERDICT.test(String(c.body ?? '')));
  if (!verdict) return { ok: false, why: 'no review verdict has been recorded on this ticket — loop-review has not passed it' };
  if (!REVIEW_PASSED.test(String(verdict.body ?? ''))) return { ok: false, why: 'the most recent review verdict on this ticket is not a PASS' };
  return { ok: true, verdict };
}

const PR_OPENED = /^\s*PR opened:\s*(https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+))\b/im;

const timeOf = (c) => { const t = Date.parse(c?.createdAt ?? ''); return Number.isFinite(t) ? t : 0; };
/** Top-level comments, newest first (by time, then by number). */
export function newestFirst(comments) {
  return comments.slice().sort((a, b) => timeOf(b) - timeOf(a) || Number(b.id) - Number(a.id));
}

/** The pull request the newest `PR opened:` line names: `{ url, owner, repo, number }`, or null. */
export function recordedPullRequest(comments) {
  for (const c of newestFirst(comments)) {
    const m = PR_OPENED.exec(String(c.body ?? ''));
    if (m) return { url: m[1], owner: m[2], repo: m[3], number: Number(m[4]) };
  }
  return null;
}

/** His merge word that still stands on this round, or null. */
export function standingMergeWord(comments, { operatorId, mergeWords = [], loopTags = [] }) {
  const all = newestFirst(comments);
  const verdictAt = all.findIndex((c) => REVIEW_VERDICT.test(String(c.body ?? '')));
  if (verdictAt < 0 || !REVIEW_PASSED.test(String(all[verdictAt].body ?? ''))) return null;
  return all.slice(0, verdictAt).find((c) => Number(c.author) === Number(operatorId)
    && !isLoopComment(c.body, loopTags) && isMergeWord(c.body, mergeWords)) ?? null;
}

const PR_STATES = ['OPEN', 'MERGED', 'CLOSED'];
/** `{ number, state }` with state OPEN, MERGED, CLOSED, or null when it could not be checked; null for no PR. */
export function prFact(pr) {
  if (!pr || typeof pr !== 'object') return null;
  const state = String(pr.state ?? '').trim().toUpperCase();
  return { number: pr.number ?? null, state: PR_STATES.includes(state) ? state : null };
}

/** The PR as the command prints it on a ticket's line. */
export function prLabel(pr) {
  const f = prFact(pr);
  if (!f) return 'no PR';
  return `PR #${f.number} ${f.state === null ? 'could not check' : f.state.toLowerCase()}`;
}

function prWhy(pr) {
  if (!pr) return '';
  if (pr.state === null) return `; PR #${pr.number}'s state could not be checked`;
  return `; PR #${pr.number} is ${pr.state.toLowerCase()}`;
}

/**
 * The verdict for one ticket. `ticket` as the tracker gives it (null: the
 * read failed), with `comments` its top-level comments (null: not read).
 * `pr` is the recorded pull request's `{ number, state }`, or absent.
 * Answers `{ verdict, why, facts }`.
 */
export function waitingVerdict({ ticket, comments, pr } = {}, { operatorId, operatorName = 'Dane', mergeWords = [], loopTags = [] } = {}) {
  const facts = { status: null, assignedToHim: null, lastWord: null, pr: prFact(pr) };
  if (!ticket) return { verdict: CANNOT_TELL, why: 'the ticket itself could not be read', facts };
  const status = statusOf(ticket);
  if (!status) return { verdict: CANNOT_TELL, why: 'the ticket has no readable status', facts };
  facts.status = status;
  if (!('assignee' in ticket)) return { verdict: CANNOT_TELL, why: 'the ticket\'s assignee could not be read', facts };
  facts.assignedToHim = ticket.assignee != null && Number(ticket.assignee) === Number(operatorId);
  if (!Array.isArray(comments)) return { verdict: CANNOT_TELL, why: 'the ticket\'s comments could not be read', facts };

  const newest = newestFirst(comments)[0] ?? null;
  facts.lastWord = newest
    ? { comment: newest, byLoop: isLoopComment(newest.body, loopTags), his: Number(newest.author) === Number(operatorId) && !isLoopComment(newest.body, loopTags) }
    : { none: true };

  if (newest && facts.lastWord.his) {
    return { verdict: NOT_WAITING, why: 'his own comment is the newest word on it — a machine owes the next move, whatever the status says', facts };
  }
  if (!DANES_STATUSES.includes(status)) {
    return { verdict: NOT_WAITING, why: `"${status}" is a machine status — a machine owns this`, facts };
  }
  const prNote = prWhy(facts.pr);
  if (status === READY_TO_LAUNCH && facts.pr && (facts.pr.state === 'MERGED' || facts.pr.state === 'CLOSED')) {
    return {
      verdict: NOT_WAITING,
      why: facts.pr.state === 'MERGED'
        ? `PR #${facts.pr.number} is merged; a machine owes the move to Live, not ${operatorName}`
        : `PR #${facts.pr.number} is closed without merging; a machine owes the next move, not ${operatorName}`,
      facts,
    };
  }
  if (status === READY_TO_LAUNCH) {
    const word = standingMergeWord(comments, { operatorId, mergeWords, loopTags });
    if (word) {
      return {
        verdict: NOT_WAITING,
        why: `his merge word${word.id != null ? ` (comment ${word.id})` : ''} still stands; the relay owes the merge, not ${operatorName}${prNote}`,
        facts,
      };
    }
  }
  if (facts.assignedToHim) {
    return { verdict: WAITING, why: `"${status}" is his lane, he is assigned, and the newest comment is not his${prNote}`, facts };
  }
  return {
    verdict: CANNOT_TELL,
    why: `"${status}" is his lane but he is NOT assigned — a half-finished handoff, so it is not in the one `
      + 'view he watches. Fix the assignment (`clickup status --task <id> --status "'
      + `${status}" --assign <his id>\`) rather than guessing whether he owes anything${prNote}`,
    facts,
  };
}

/** The one-line answer. */
export function verdictLine(result, operatorName = 'Dane') {
  if (!result) return 'CANNOT TELL — no verdict was produced';
  if (result.verdict === WAITING) return `WAITING ON ${operatorName.toUpperCase()} — ${result.why}`;
  if (result.verdict === NOT_WAITING) return `NOT waiting on ${operatorName} — ${result.why}`;
  return `CANNOT TELL — ${result.why}`;
}

/** 1 when any ticket could not be decided, else 3 when any waits on him, else 0. */
export function exitCodeFor(verdicts) {
  if (verdicts.includes(CANNOT_TELL)) return 1;
  if (verdicts.includes(WAITING)) return 3;
  return 0;
}

/** The summary line, saying how many tickets were looked at, so a partial read never looks like "nothing". */
export function sweepSummary({ checked, waiting, cannotTell, lists = [] }, operatorName = 'Dane') {
  const where = lists.length ? ` across ${lists.join(' + ')}` : '';
  const head = waiting === 0
    ? `Nothing is waiting on ${operatorName} — checked ${checked} open ticket(s)${where}.`
    : `${waiting} ticket(s) waiting on ${operatorName} — checked ${checked} open ticket(s)${where}.`;
  return cannotTell === 0 ? head : `${head} ${cannotTell} could NOT be decided — do not assume either way.`;
}
