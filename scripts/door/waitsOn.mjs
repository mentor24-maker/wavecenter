/**
 * The `Waits on:` rule, written once in WaveCenter's own door (WC-280):
 * `queue --claimable` reads it now, and `claim` (a later ticket) will read
 * the same function, so the two can never disagree about what a ticket
 * waits for.
 *
 * A ticket says it builds on another with a line of its own in its
 * description:
 *
 *   Waits on: WC-279
 *   - **Waits on:** WC-12, WC-14
 *
 * Any letter case; one or more ticket ids, separated by commas; a list
 * marker, a quote mark or bold around the words is fine. A ClickUp link
 * (`https://app.clickup.com/t/<id>`) counts as its id, for tickets written
 * before the move to the tracker. Prose that only mentions waiting holds
 * nothing back. Anything on the line that is not an id or a link holds the
 * ticket back, never gets dropped: "Waits on: WC-1 and WC-2" read as
 * nothing would let the ticket be taken early.
 *
 * A ticket is held while anything it waits on is still open (not `Live`),
 * or cannot be read: a read that failed never counts as finished.
 */
import { isClosed } from './statuses.mjs';

const CLICKUP_LINK = String.raw`https?:\/\/app\.clickup\.com\/t\/(?:\d+\/)?([a-z0-9]+)\/?`;
/** One piece of the line: a bare id, a link, a link in <angle brackets>, or a markdown link `[text](link)`. */
const LINK_PIECE = new RegExp(String.raw`^(?:<?${CLICKUP_LINK}>?|\[[^\]]*\]\(${CLICKUP_LINK}\))$`, 'i');
const BARE_ID = /^[a-z0-9][a-z0-9-]*$/i;
/** The line: optional quote marks, an optional list marker, optional bold or italic around the words. */
const WAITS_ON_LINE = /^[ \t]*(?:>[ \t]*)*(?:(?:[-*+]|\d+[.)])[ \t]+)?[*_]{0,2}waits on:[*_]{0,2}(.*)$/gim;

/**
 * What a description says it waits on: `ids` (lower case, in order, each
 * once) and `unparsed`, every piece of a `Waits on:` line that is not an id
 * or a link.
 */
export function readWaitsOn(description) {
  const ids = [];
  const unparsed = [];
  for (const line of String(description ?? '').matchAll(WAITS_ON_LINE)) {
    const rest = line[1].trim();
    if (!rest.replace(/[`*_.\s]/g, '')) { unparsed.push('(nothing named)'); continue; }
    for (const raw of rest.split(',')) {
      const piece = raw.trim().replace(/^[`*_]+|[`*_.]+$/g, '');
      if (!piece) continue;
      const link = LINK_PIECE.exec(piece);
      const id = link ? (link[1] || link[2]) : (BARE_ID.test(piece) ? piece : '');
      if (!id) unparsed.push(piece);
      else if (!ids.includes(id.toLowerCase())) ids.push(id.toLowerCase());
    }
  }
  return { ids, unparsed };
}

/**
 * Why a ticket is held back, one line per reason; none means it may be
 * taken. `stateOf(id)` answers 'open', 'closed' or 'unreadable' for each id
 * its line names. `unreadable` is true when any reason is a failed read.
 */
export function holdReasons(ticket, stateOf) {
  const { ids, unparsed } = readWaitsOn(ticket?.description);
  const reasons = unparsed.map((piece) => `its Waits on: line names "${piece}", which is not a ticket id or link`);
  let unreadable = false;
  for (const id of ids) {
    const state = stateOf(id);
    if (state === 'closed') continue;
    if (state === 'open') reasons.push(`waits on ${id} (still open)`);
    else { reasons.push(`waits on ${id} (could not be read)`); unreadable = true; }
  }
  return { reasons, unreadable };
}

/**
 * 'open', 'closed' or 'unreadable' for every ticket the given tickets'
 * `Waits on:` lines name, as a Map keyed by the lower-case id. An id in
 * `openIds` is known open without asking; every other one is read from the
 * tracker once.
 */
export async function prerequisiteStates(tracker, tickets, openIds = []) {
  const open = new Set(openIds.map((id) => String(id).toLowerCase()));
  const states = new Map();
  for (const ticket of tickets) {
    for (const id of readWaitsOn(ticket?.description).ids) {
      if (states.has(id)) continue;
      if (open.has(id)) { states.set(id, 'open'); continue; }
      const read = await tracker.getTicket(id);
      const status = read.ok ? read.body?.status : null;
      if (!status) states.set(id, 'unreadable');
      else states.set(id, isClosed(status) ? 'closed' : 'open');
    }
  }
  return states;
}
