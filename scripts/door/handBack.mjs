/**
 * Dane's other written words, read for WaveCenter's own merge lane (WC-293):
 * his answer on a `Needs your input` ticket, and his close word on a
 * `Ready to launch` ticket. Pure: no network, no clock, no writes. relay.mjs
 * does the reads (the ticket with its comments, the PR's state on GitHub)
 * and the writes, and hands the facts in here.
 *
 * WHY (Dane on WC-278, 11/28, choosing A): WaveCenter's merge lane is its
 * own, written for WaveCenter and talking to the tracker only through its
 * API, never a copy of Spirality's code. These are the rules the old relay
 * carried out until WC-294 moved the relay schedule here, written again so
 * the switch was a change of one word: the same outcomes, the same log lines,
 * and the same markers on the ticket, so a word the old relay already acted
 * on stays spent for this one.
 *
 * The question and the answer (both lanes):
 *   - The question is the newest QUESTION CARD: a top-level comment a loop
 *     wrote (its `[machine]` line) that carries the `NEEDED FROM DANE:`
 *     banner `ask` draws. A comment of his can never be the card, and a card
 *     can never be his answer.
 *   - His answer is his newest top-level comment (his seat, not a loop's
 *     note) NEWER than that card. Anything older belonged to an earlier
 *     round and does nothing.
 *   - A `HELD BY HAND —` note a loop wrote, newer than the card, withholds
 *     the move: he is driving the ticket from his own session.
 *   - No card at all: no answer can be told from something he said last
 *     week, so nothing moves and the line says a session must move it.
 *   - An answer that carries the done reply (`[bus-relay-handback-done]`)
 *     is spent: a ticket he parks there again by hand stays put.
 *
 * Where an answered `Needs your input` ticket goes (the contract's table,
 * docs/LOOP_ENGINEERING.md):
 *   his answer is a close word        → Live (an open PR is left untouched,
 *                                        and the line says so)
 *   no "PR opened:" line              → Queued
 *   its PR is open                    → Rework (the branch is the work)
 *   its PR is merged                  → Live, or Queued when the
 *                                        description's "Next slice:" line
 *                                        names more work
 *   its PR was closed without merging → Queued
 *   its PR could not be read          → nothing moves
 *
 * His close word on a `Ready to launch` ticket: the same question and
 * answer, one rule more, because that status waits on a merge. It goes Live
 * only when its work IS merged: its own PR, or, with none of its own, the
 * PR a catch-up ticket was filed to unstick (the `- PR:` line under
 * `## The branch`). Otherwise the reason is said once, under his word, and
 * the word stays good for the first pass after the merge.
 */
import { asInstruction, isLoopComment, unescaped } from './waiting.mjs';

/** The markers the old relay writes under his answer; kept word for word, so its markers count here. */
export const DONE_MARKER = '[bus-relay-handback-done]';
export const FAILURE_MARKER = '[bus-relay-handback]';
export const CLOSE_REFUSED_MARKER = '[bus-relay-close-refused]';
export const HOLD_MARKER = 'HELD BY HAND —';

/**
 * The whole comment must be one of these, once formatting and a closing full
 * stop are taken off; never a sentence that contains one. "done" and
 * "nothing to do" are left out on purpose: he writes them after doing what a
 * card asked of HIM, which means carry on, not close.
 */
export const CLOSE_WORDS = Object.freeze([
  'close', 'close it', 'close this', 'close this ticket', 'close the ticket', 'close it please',
  'please close it', 'please close', 'yes close it', 'yes, close it', 'ok close it', 'ok, close it', 'closed',
]);

/** Is the whole comment a close word? */
export function isCloseWord(text) {
  const said = asInstruction(text);
  return Boolean(said) && CLOSE_WORDS.includes(said);
}

/** How the target status is named in a line or a note. */
export const DISPLAY = Object.freeze({ queued: 'Queued', rework: 'Rework', live: 'Live' });
export const displayOf = (status) => DISPLAY[String(status ?? '').toLowerCase()] ?? String(status ?? '');

const timeOf = (c) => { const t = Date.parse(c?.createdAt ?? ''); return Number.isFinite(t) ? t : 0; };
const isTop = (c) => c && c.parent == null;
const text = (c) => unescaped(c?.body ?? '');

/** The banner a card carries (`renderCard` in card.mjs), for this operator. */
export const bannerFor = (who = 'Dane') => `NEEDED FROM ${String(who).toUpperCase()}:`;

/** A question card: a loop's top-level note carrying the banner. */
export function isQuestionCard(c, { loopTags = [], who = 'Dane' } = {}) {
  return isTop(c) && text(c).includes(bannerFor(who)) && isLoopComment(c.body, loopTags);
}

/** A hold note: a loop's top-level note whose first line starts `HELD BY HAND —`. */
export function isHoldNote(c, { loopTags = [] } = {}) {
  if (!isTop(c) || !isLoopComment(c.body, loopTags)) return false;
  const first = text(c).split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  return first.startsWith(HOLD_MARKER);
}

/** His own top-level comment: his seat and not a loop's note. A comment with no author is nobody's. */
export function isHis(c, { operatorId, loopTags = [] }) {
  return isTop(c) && c.author != null && String(c.author).trim() !== ''
    && Number(c.author) === Number(operatorId) && !isLoopComment(c.body, loopTags);
}

/**
 * Which of his comments, if any, answers the newest question card.
 * `{ state, answer, questionAt }`, state one of 'answered', 'none' (no word
 * of his newer than the card), 'hand-held', 'no-question'.
 */
export function answerToCard(comments, { operatorId, loopTags = [], who = 'Dane' }) {
  const all = (Array.isArray(comments) ? comments : []).filter(Boolean);
  const newestAt = (pick) => all.filter(pick).reduce((m, c) => Math.max(m, timeOf(c)), 0);
  const questionAt = newestAt((c) => isQuestionCard(c, { loopTags, who }));
  const answers = all.filter((c) => isHis(c, { operatorId, loopTags }) && timeOf(c) > questionAt);
  const newest = answers.reduce((n, c) => (!n || timeOf(c) > timeOf(n) || (timeOf(c) === timeOf(n) && Number(c.id) > Number(n.id)) ? c : n), null);
  // Read before the no-card case: a ticket parked by hand with no card is the hold's main customer.
  const heldAt = newestAt((c) => isHoldNote(c, { loopTags }));
  if (heldAt && heldAt >= questionAt) return { state: 'hand-held', answer: newest, questionAt };
  if (!questionAt) return { state: 'no-question', answer: null, questionAt: 0 };
  if (!newest) return { state: 'none', answer: null, questionAt };
  return { state: 'answered', answer: newest, questionAt };
}

/** The replies under one comment, oldest first. */
export function repliesUnder(comments, id) {
  return (Array.isArray(comments) ? comments : [])
    .filter((c) => c && c.parent != null && String(c.parent) === String(id))
    .sort((a, b) => timeOf(a) - timeOf(b) || Number(a.id) - Number(b.id));
}

const says = (replies, marker) => (replies ?? []).some((r) => text(r).trimStart().startsWith(marker));
/** Did a hand-back (or a close) on this answer already complete? */
export const showsDone = (replies) => says(replies, DONE_MARKER);
/** Has a failed move on this answer already been noted? (The done marker starts with the same letters, so it is told apart.) */
export const showsFailure = (replies) => (replies ?? []).some((r) => {
  const t = text(r).trimStart();
  return t.startsWith(FAILURE_MARKER) && !t.startsWith(DONE_MARKER);
});

/** The reason the newest close refusal under his word gave: null for none, '' when it cannot be read. */
export function latestCloseRefusal(replies) {
  const said = (replies ?? []).map(text).map((t) => t.trimStart()).filter((t) => t.startsWith(CLOSE_REFUSED_MARKER));
  if (!said.length) return null;
  const m = /^Not closed yet: (.*)\.$/m.exec(said.at(-1).slice(CLOSE_REFUSED_MARKER.length).trim());
  return m ? m[1] : '';
}

// ── The words written under his answer ─────────────────────────────────────

/** The done reply: his answer is spent. */
export function doneText({ target, at }) {
  const what = String(target).toLowerCase() === 'live'
    ? `Your answer was read and this ticket was closed (moved to "${displayOf(target)}"), as you asked.`
    : `Your answer was read and this ticket was returned to "${displayOf(target)}", so it is back with the machines.`;
  return `${DONE_MARKER} ${what}\n\nThis note is what stops a later pass acting on the same answer twice: park the ticket here again and it will be left where you put it. (Automatic — relay, ${at}.)`;
}

/** The note when the move did not happen, written once per answer. */
export function failureText({ target, before, now, why, stillHis, at }) {
  if (stillHis) {
    return `${FAILURE_MARKER} Your answer was read, but returning this ticket to "${displayOf(target)}" FAILED (${why}), so it is still in "${before}".\n\nNothing is lost: the next relay pass reads this again from the trail above and tries the move again. (Automatic — relay, ${at}.)`;
  }
  return `${FAILURE_MARKER} Your answer was read, but returning this ticket to "${displayOf(target)}" did not stick: it reads back as "${now}". The relay only reads tickets in "Needs your input", so no later pass will retry this; a session needs to look. (Automatic — relay, ${at}.)`;
}

/** The once-only reply when his close word cannot close it yet. */
export function closeRefusedText({ why, pending, at }) {
  const next = pending
    ? 'Your close word still stands: the first relay pass after its work is merged moves it to Live.'
    : 'No merge is coming that would show its work landed, so your close word cannot move it. To finish it, tell a session to close it by hand, or answer in VS Code with what should happen instead.';
  return `${CLOSE_REFUSED_MARKER} Not closed yet: ${why}.\n\nThis ticket stays where it is. ${next} (Automatic — relay, ${at}.)`;
}

// ── The decisions ──────────────────────────────────────────────────────────

/**
 * Where an answered `Needs your input` ticket goes.
 * `pr` is null (no "PR opened:" line) or `{ number, state, why? }`, state ''
 * when it could not be read. `merged` is where a merged ticket goes
 * (relay.mjs `afterMerge` on the description: `{ status, why }`), asked
 * only when the PR is merged. Answers `{ act, target, why, failureNoted }`,
 * act one of 'move', 'waiting', 'held', 'no-card', 'handled', 'cannot-tell'.
 */
export function handBackPlan({ verdict, replies, pr, merged }) {
  const quiet = (act, why) => ({ act, target: null, why, failureNoted: false });
  const state = verdict?.state;
  if (state === 'hand-held') return quiet('held', 'a "HELD BY HAND" note is newer than the question card — the session driving it moves it');
  if (state === 'no-question') return quiet('no-card', 'there is no machine-written question card on this ticket, so no reply can be told apart from an older one — a session must move it');
  if (state === 'none') return quiet('waiting', 'no reply of his is newer than the question card');
  if (state !== 'answered') return quiet('cannot-tell', `the answer could not be read (${state || 'no verdict'})`);
  if (showsDone(replies)) return quiet('handled', 'his newest answer was already acted on — the ticket was parked here again by hand, so it stays');
  const failureNoted = showsFailure(replies);
  const move = (target, why) => ({ act: 'move', target, why, failureNoted });

  if (isCloseWord(verdict.answer?.body)) {
    const open = pr && String(pr.state || '').toUpperCase() === 'OPEN';
    return move('live', open ? `your answer says to close it — note PR #${pr.number || '?'} is still open and was not touched` : 'your answer says to close it');
  }
  if (!pr) return move('queued', 'nothing has been built for this ticket (no "PR opened:" line on it)');
  const which = pr.number ? `PR #${pr.number}` : 'its pull request';
  const prState = String(pr.state || '').trim().toUpperCase();
  if (prState === 'MERGED') {
    const next = typeof merged === 'function' ? merged() : merged;
    if (!next?.status) return { act: 'cannot-tell', target: null, failureNoted, why: `${which} is merged, but where a merged ticket goes could not be read` };
    if (next.status !== 'Live') return move('queued', `${which} is already merged, but ${next.why}`);
    return move('live', `${which} is already merged — this work is live`);
  }
  if (prState === 'OPEN') return move('rework', `${which} is still open — the branch behind it is the work`);
  if (prState === 'CLOSED') return move('queued', `${which} was closed without merging — there is nothing to continue`);
  return {
    act: 'cannot-tell', target: null, failureNoted,
    why: `${which} is on this ticket's trail but its state could not be read (${pr.why || 'reason unknown'}), so where this ticket belongs is unknown — it is left in "needs your input" rather than risking a build loop claiming merged work`,
  };
}

/**
 * His close word on a `Ready to launch` ticket. Answers `{ act, target, why, pending }`,
 * act one of 'not-close' (the merge step decides), 'move', 'refuse',
 * 'refused-quiet', 'cannot-tell'. `pending` is true only while the PR is
 * still open, the one case a later merge can still close it.
 */
export function closePlan({ verdict, replies, ownPr, unstuckPr }) {
  const pass = (why) => ({ act: 'not-close', target: null, why, pending: false });
  const state = verdict?.state;
  if (state === 'hand-held') return pass('a "HELD BY HAND" note is newer than the question card');
  if (state !== 'answered') return pass('no answer of his is newer than the question card');
  if (!isCloseWord(verdict.answer?.body)) return pass('his newest answer is not a close word');
  if (showsDone(replies)) return pass('his close word was already acted on');

  const pr = ownPr || unstuckPr || null;
  const which = pr ? `PR #${pr.number || '?'}` : '';
  const whose = ownPr ? `its own ${which}` : `${which}, the pull request this ticket was filed to unstick,`;
  let refusal;
  let pending = false;
  if (!pr) {
    refusal = 'this ticket has no pull request of its own and names none it was filed to unstick, so nothing shows its work is merged';
  } else {
    const prState = String(pr.state || '').trim().toUpperCase();
    if (prState === 'MERGED') return { act: 'move', target: 'live', why: `your answer says to close it, and ${whose} is merged`, pending: false };
    if (!prState) return { act: 'cannot-tell', target: null, why: `${which} could not be read (${pr.why || 'reason unknown'}), so whether its work is merged is unknown — left in Ready to launch`, pending: false };
    pending = prState === 'OPEN';
    refusal = pending ? `${whose} is still open, so its work is not live yet` : `${whose} was closed without merging, so its work never landed`;
  }
  if (latestCloseRefusal(replies) === refusal) return { act: 'refused-quiet', target: null, why: `${refusal} (already said)`, pending };
  return { act: 'refuse', target: null, why: refusal, pending };
}

/**
 * The PR a catch-up ticket was filed to unstick: the `- PR:` line under
 * `## The branch` in its description (catchUpBody in conflicts.mjs writes
 * it). `{ url, owner, repo, number }`, or null.
 */
export function unstuckPullRequest(description) {
  const all = String(description ?? '').replace(/\r\n?/g, '\n');
  const at = all.search(/^##\s+The branch\s*$/m);
  if (at === -1) return null;
  const section = all.slice(at).split('\n').slice(1);
  const end = section.findIndex((l) => /^##\s/.test(l));
  const m = /^\s*[-*]\s+PR:\s+(https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+))\b/m
    .exec((end === -1 ? section : section.slice(0, end)).join('\n'));
  return m ? { url: m[1], owner: m[2], repo: m[3], number: Number(m[4]) } : null;
}

/**
 * How It Ended for a ticket this moves to Live: `done` when its work is
 * merged (the merge lane's own rule); otherwise null, left blank, because a
 * close word alone does not say whether the work was dropped or already
 * done some other way, and a blank ending still counts as finished.
 */
export function endingFor({ target, pr, unstuckPr = null }) {
  if (String(target).toLowerCase() !== 'live') return null;
  const merged = (p) => String(p?.state || '').toUpperCase() === 'MERGED';
  return merged(pr) || merged(unstuckPr) ? 'done' : null;
}
