/**
 * The tracker's eight statuses as WaveCenter's own door reads them (WC-280),
 * and the order the build lane takes work in. Written for WaveCenter; the
 * tracker gives a ticket's status, priority and creation time as plain
 * fields (`status: "queued"`, `priority: "high"`, `createdAt: <ISO time>`).
 *
 *   Requested → Rework → Queued → Building → In review →
 *   Needs your input / Ready to launch → Live
 *
 * Two are Dane's (`Needs your input`, `Ready to launch`); `Live` is the one
 * closed status. The build lane takes every `Rework` ticket before any
 * `Queued` one: rework oldest first whatever its priority (it is finished,
 * not started), queued by priority, then oldest.
 */

export const REWORK = 'rework';
export const QUEUED = 'queued';
export const NEEDS_YOUR_INPUT = 'needs your input';
export const READY_TO_LAUNCH = 'ready to launch';
export const LIVE = 'live';

/** All eight, in the order work moves through them (WC-283: `status` and `ask` take only these). */
export const STATUSES = Object.freeze(['requested', REWORK, QUEUED, 'building', 'in review', NEEDS_YOUR_INPUT, READY_TO_LAUNCH, LIVE]);

/** What the build lane may take, in the order it takes them. */
export const CLAIMABLE = Object.freeze([REWORK, QUEUED]);

/** Dane's two statuses. */
export const DANES_STATUSES = Object.freeze([NEEDS_YOUR_INPUT, READY_TO_LAUNCH]);

/** Best first; a priority not on the list sorts after all of them. */
const PRIORITY_ORDER = Object.freeze(['urgent', 'high', 'normal', 'low']);

/** A ticket's status in lower case, '' when it has none. */
export function statusOf(ticket) {
  return String((typeof ticket === 'string' ? ticket : ticket?.status) ?? '').trim().toLowerCase();
}

export const isDanes = (status) => DANES_STATUSES.includes(statusOf(status));
export const isClosed = (status) => statusOf(status) === LIVE;

function priorityPlace(ticket) {
  const at = PRIORITY_ORDER.indexOf(String(ticket?.priority ?? '').trim().toLowerCase());
  return at === -1 ? PRIORITY_ORDER.length : at;
}

/** Milliseconds since 1970 for the ticket's creation; a missing time counts as oldest. */
export function createdMs(ticket) {
  const t = Date.parse(ticket?.createdAt ?? '');
  return Number.isFinite(t) ? t : 0;
}

/** Within one status: highest priority first, then oldest. */
export function byPriorityThenAge(a, b) {
  return priorityPlace(a) - priorityPlace(b) || createdMs(a) - createdMs(b);
}

/** The build lane's order over the tickets it may take; other tickets are left out. */
export function buildOrder(tickets) {
  const tier = (t) => CLAIMABLE.indexOf(statusOf(t));
  return (Array.isArray(tickets) ? tickets : [])
    .filter((t) => t && typeof t === 'object' && tier(t) !== -1)
    .sort((a, b) => {
      if (tier(a) !== tier(b)) return tier(a) - tier(b);
      if (statusOf(a) === QUEUED) return byPriorityThenAge(a, b);
      return createdMs(a) - createdMs(b);
    });
}
