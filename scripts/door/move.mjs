/**
 * Moving a ticket and handing it to Dane, on WaveCenter's own door (WC-283):
 * `status` and `ask`. These carry WaveCenter's most important rules:
 *
 *   - Two statuses are Dane's, `Needs your input` and `Ready to launch`, and
 *     only `ask` may set them: `status` refuses both, so a ticket never
 *     lands in front of him without a card saying what he is asked.
 *   - Moving into his statuses assigns him; moving into a machine status
 *     clears the assignee. Assignment is the hand-off signal: his view shows
 *     what is assigned to him.
 *   - His card has a fixed shape (card.mjs), checked before anything is written.
 *   - A ticket goes to `Ready to launch` only when its newest review verdict
 *     is a PASS.
 *   - He is never asked twice: not when his own comment is the newest one
 *     (a machine owes the next move), and not when the ticket already sits
 *     in that status of his with a card he has not answered.
 *
 * Written for WaveCenter, talking to the tracker only through its API
 * (scripts/door/tracker.mjs: `PATCH /tickets/<id>` with `status`,
 * `assignee` and `ifStatus`, `POST /tickets/<id>/comments`). The options,
 * the lines printed and the exit codes are the ones today's
 * the old door's `status` and `ask` use, so the later switch of the
 * skills is a change of one word:
 *
 *   status --task WC-<n> --status S [--if-status S]
 *       `Task WC-<n>: "<was>" -> "<now>", assigned: (nobody) (verified from the write response).`
 *   ask --task WC-<n> [--status "Needs your input"|"Ready to launch"] --body-file <f|-> [--no-move]
 *       `Task WC-<n>: card <c> posted, "<was>" -> "<now>", assigned: Dane (1).`
 *       `Task WC-<n>: card <c> posted (status untouched, --no-move).`
 *
 * Exit codes: 0 moved (or posted) and read back; 1 the tracker refused, or
 * what reads back is not what was written (CLAUDE.md rule 6), and the line
 * says which; 2 refused before anything was written (a usage mistake, one
 * of Dane's statuses given to `status`, a card not in shape, Ready to
 * launch without a PASS, or Dane already answered or already asked);
 * 3 `--if-status` did not match: the ticket moved, take the next one.
 *
 * Both clear the build pass's claim marker (claim.mjs, WC-285) once a move
 * of the marked ticket out of Building has read back, as today's door does,
 * so the next pass's `pass-reconcile` does not find a stale one.
 *
 * Not here (their own tickets, WC-278's plan): the old door's refusal to ask
 * about a catch-up ticket whose pull request already merged (the merge
 * lane's own tickets).
 */
import { checkCard, renderCard, cardLanded, CARD_SHAPE } from './card.mjs';
import { seatNames, trailOf } from './read.mjs';
import { DANES_STATUSES, READY_TO_LAUNCH, STATUSES, isDanes, statusOf } from './statuses.mjs';
import { isLoopComment, newestFirst, reviewGate } from './waiting.mjs';
import { stamped } from './write.mjs';
import { clearMarkerFor } from './claim.mjs';

export const MOVE_COMMANDS = Object.freeze(['status', 'ask']);

export const MOVE_USAGE = `  status --task WC-<n> --status S [--if-status S]      a machine status; clears the assignee
  ask --task WC-<n> [--status "Needs your input"|"Ready to launch"] --body-file <f|-> [--no-move]
                                                      Dane's card, then his status; assigns him`;

/** The status as the eight are written on the tracker page, for messages. */
const SHOWN = Object.freeze({
  requested: 'Requested', rework: 'Rework', queued: 'Queued', building: 'Building', 'in review': 'In review',
  'needs your input': 'Needs your input', 'ready to launch': 'Ready to launch', live: 'Live',
});
export const shown = (status) => SHOWN[statusOf(status)] ?? String(status);

/** A status a caller typed, read: `{ status }` (lower case, one of the eight) or `{ problem }`. */
export function readStatus(raw) {
  const s = statusOf(raw);
  if (STATUSES.includes(s)) return { status: s };
  return { problem: `"${raw}" is not a status; the eight are ${STATUSES.map(shown).join(', ')}.` };
}

/** Why `status` will not set one of Dane's statuses, line by line (exit 2). */
export function danesStatusRefusal(id, status) {
  return [
    `"${shown(status)}" is a handoff to Dane, not just a status. Use \`ask\`, which posts his card and moves the status together:`,
    `  npm run wavecenter -- ask --task ${id} --status "${shown(status)}" --body-file -`,
    `The card: ${CARD_SHAPE}`,
    'Nothing was written.',
  ];
}

/** Is this comment Dane's own word (his seat, and not a loop writing under it)? */
function isHis(comment, door) {
  return door.operatorId != null && Number(comment?.author) === Number(door.operatorId) && !isLoopComment(comment?.body, door.loopTags);
}

/** A card a loop posted (the banner line `ask` writes). */
const isCard = (comment, door) => isLoopComment(comment?.body, door.loopTags) && /^NEEDED FROM DANE:/m.test(String(comment?.body ?? ''));

/** The ticket's assignee as the lines print it. */
async function assignedText(ticket, nameOf) {
  if (ticket?.assignee == null) return '(nobody)';
  return `${await nameOf(ticket.assignee)} (${ticket.assignee})`;
}

/** `status`: a machine status, guarded on `ifStatus` when given; the assignee cleared; read back. */
export async function runStatus({ id, status, ifStatus, tracker, passMarker, out, err }) {
  // Checked again here, not only in commands.mjs: this is the rule that keeps his two statuses his.
  if (isDanes(status)) { for (const line of danesStatusRefusal(id, status)) err(line); return 2; }

  const before = await tracker.getTicket(id);
  if (!before.ok) { err(`could not read ${id}: ${before.problem}. Nothing was written.`); return 1; }
  const was = before.body?.status ?? '?';
  if (ifStatus && statusOf(was) !== ifStatus) {
    err(`NOT moved: expected status "${shown(ifStatus)}" but the task is "${was}" — another loop or Dane got there first. Take the next task.`);
    return 3;
  }
  // The guard goes to the tracker too: its store refuses a raced write in one step.
  const fields = { status, assignee: null };
  if (ifStatus) fields.ifStatus = ifStatus;
  const wrote = await tracker.changeTicket(id, fields);
  if (wrote.status === 409) {
    err(`NOT moved: expected status "${shown(ifStatus ?? was)}" but the tracker refused the write — ${String(wrote.body?.message ?? 'the ticket moved').replace(/\.$/, '')}. Another loop or Dane got there first. Take the next task.`);
    return 3;
  }
  if (!wrote.ok) { err(`NOT moved: ${id} to "${shown(status)}": ${wrote.problem}`); return 1; }
  const back = await tracker.getTicket(id);
  if (!back.ok) { err(`${id} was moved but could not be read back, so it is not known to have saved: ${back.problem}`); return 1; }
  const now = back.body?.status ?? '?';
  if (statusOf(now) !== status) { err(`Status did NOT stick: asked for "${shown(status)}", ${id} reads back "${now}".`); return 1; }
  const nameOf = seatNames(tracker);
  if (back.body?.assignee != null) { err(`Assignees did NOT clear: ${await assignedText(back.body, nameOf)} still on ${id}.`); return 1; }
  out(`Task ${id}: "${was}" -> "${now}", assigned: (nobody) (verified from the write response).`);
  clearMarkerFor(passMarker, id, now, err);
  return 0;
}

/**
 * The refusals `ask` makes after reading the ticket, before it writes:
 * lines for `err` and exit 2, or null to carry on. `flags` are the caller's
 * on-the-record overrides (`operatorAsked`, `afterHisAnswer`, `askAgain`).
 */
export function askRefusal({ id, ticket, status, door, flags = {} }) {
  const trail = trailOf(ticket);
  const nothing = 'Nothing was posted and the status has NOT moved.';
  if (status === READY_TO_LAUNCH && !flags.operatorAsked) {
    const gate = reviewGate(trail);
    if (!gate.ok) {
      return [
        `"Ready to launch" is Dane's safe-to-merge signal, and ${gate.why}.`,
        `${nothing} If review really did pass, its verdict goes on the ticket first.`,
      ];
    }
  }
  const newest = newestFirst(trail)[0];
  if (newest && isHis(newest, door) && !flags.afterHisAnswer) {
    return [
      `REFUSED — Dane's own comment is the NEWEST one on ${id}, so a machine owes the next move.`,
      'Handing it back now asks him to answer twice. Read what he said:',
      `  npm run wavecenter -- waiting --task ${id}`,
      'If this really is a NEW question, say so on the record: ... --after-his-answer',
      nothing,
    ];
  }
  if (statusOf(ticket) === status && !flags.askAgain) {
    const all = newestFirst(trail);
    const card = all.findIndex((c) => isCard(c, door));
    const answered = card !== -1 && all.slice(0, card).some((c) => isHis(c, door));
    if (card !== -1 && !answered) {
      return [
        `REFUSED — ${id} is already in "${ticket.status}" with a card Dane has not answered yet, so he has been asked.`,
        'A second card puts the same question in front of him twice. To add something, post a plain note:',
        `  npm run wavecenter -- comment --task ${id} --body-file -`,
        'If this really is a different question, say so on the record: ... --ask-again',
        nothing,
      ];
    }
  }
  return null;
}

/** `ask`: check the card, post it, move the ticket into his status and assign him; both read back. */
export async function runAsk({ id, status, noMove, body, flags = {}, tracker, door, passMarker, out, err }) {
  // The card is checked against the status it goes into; with --no-move, against the ticket's own (read below).
  let checked = checkCard(body, { status: noMove ? undefined : status });
  if (noMove && !checked.problems.length) {
    const own = await tracker.getTicket(id);
    if (own.ok) checked = checkCard(body, { status: statusOf(own.body?.status) });
  }
  if (checked.problems.length) {
    err(`The card is not in the required shape:\n\n- ${checked.problems.join('\n- ')}\n\nNothing was posted and no status was moved.`);
    return 2;
  }
  if (!noMove && !DANES_STATUSES.includes(status)) {
    err(`\`ask\` hands work to Dane, so --status must be one of: ${DANES_STATUSES.map(shown).join(', ')}. For a machine status use \`status\`.`);
    return 2;
  }
  if (!noMove && door.operatorId == null) { err('spirality.project.json names no operatorUserId, so Dane cannot be assigned. Nothing was posted.'); return 1; }

  const before = await tracker.getTicket(id);
  if (!before.ok) { err(`could not read ${id}: ${before.problem}. Nothing was posted.`); return 1; }
  if (!Array.isArray(before.body?.comments)) { err(`${id} came back without its comments, so whether Dane already answered is unknown. Nothing was posted.`); return 1; }
  if (!noMove) {
    const refusal = askRefusal({ id, ticket: before.body, status, door, flags });
    if (refusal) { for (const line of refusal) err(line); return 2; }
  }

  const text = stamped(renderCard(checked.card));
  const posted = await tracker.postComment(id, text);
  if (!posted.ok) { err(`NOT posted: the card on ${id}: ${posted.problem}. The status has NOT been moved.`); return 1; }
  const cardId = posted.body?.id;
  if (cardId == null) { err(`The card on ${id} was sent, but the tracker answered without its id, so it is not known to have saved. The status has NOT been moved.`); return 1; }
  const read = await tracker.getTicket(id);
  if (!read.ok) { err(`Card ${cardId} was posted on ${id} but could not be read back: ${read.problem}. The status has NOT been moved.`); return 1; }
  const stored = (read.body?.comments ?? []).find((c) => String(c?.id) === String(cardId));
  const lost = stored ? cardLanded(checked.card, stored.body) : `card ${cardId} is not on ${id} when it is read back`;
  if (lost) { err(`The card did NOT land intact: ${lost}. Comment ${cardId} may be on the task; the status has NOT been moved.`); return 1; }
  if (noMove) { out(`Task ${id}: card ${cardId} posted (status untouched, --no-move).`); return 0; }

  const was = read.body?.status ?? '?';
  const moved = await tracker.changeTicket(id, { status, assignee: Number(door.operatorId), ifStatus: statusOf(was) });
  if (!moved.ok) {
    err(`The card posted (comment ${cardId}) but the status did NOT move: ${moved.status === 409 ? `${id} moved while the card was posted` : moved.problem}.`);
    return 1;
  }
  const back = await tracker.getTicket(id);
  if (!back.ok) { err(`Card ${cardId} posted and ${id} moved, but it could not be read back, so the move is not known to have saved: ${back.problem}`); return 1; }
  const now = back.body?.status ?? '?';
  if (statusOf(now) !== status) { err(`Card posted (comment ${cardId}), but the status did NOT stick: asked "${shown(status)}", got "${now}".`); return 1; }
  if (Number(back.body?.assignee) !== Number(door.operatorId) || back.body?.assignee == null) {
    err(`Card posted and status moved to "${now}", but ${door.operatorName} is NOT assigned — the handoff is incomplete.`);
    return 1;
  }
  out(`Task ${id}: card ${cardId} posted, "${was}" -> "${now}", assigned: ${await assignedText(back.body, seatNames(tracker))}.`);
  clearMarkerFor(passMarker, id, now, err);
  return 0;
}
