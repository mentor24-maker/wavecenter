/**
 * Conflicting pull requests on WaveCenter's own merge lane (WC-306): the
 * catch-up ticket a build pass fixes the conflict through, and the
 * `git merge-tree` check run after each merge the lane makes.
 *
 * WHY (loop-review on WC-290, round 2): the lane refused a conflicting PR
 * and stopped there, so once the relay schedule switches over (WC-294) a
 * conflict would sit in Ready to launch with nothing working on it. The old
 * relay files an ordinary Queued ticket the build lane drains; this does
 * the same, through the tracker's API, with no code from Spirality (Dane on
 * WC-269). A script never resolves a conflict: the ticket is a build pass's
 * work.
 *
 * What both relays share is on the tickets themselves, so either relay finds
 * what the other filed and neither files twice:
 *   - the ticket's NAME: "Find out why PR #<n> (<branch>) will not merge"
 *     when only GitHub called it a conflict, "Resolve the merge conflict on
 *     PR #<n> (<branch>)" when git confirmed it;
 *   - the line on the waiting ticket, first line of its note:
 *     `CONFLICT TICKET FILED: PR #<n> — <tracker address>/tickets/WC-<m>`;
 *   - the `- PR: <url>` line under "## The branch" in the filed ticket.
 *
 * Everything here is pure: the relay passes in what it read.
 */
import { QUEUED, REWORK, statusOf } from './statuses.mjs';
import { newestFirst, unescaped } from './waiting.mjs';

/** The two kinds of conflict a ticket is filed for. */
export const KINDS = Object.freeze({
  /** GitHub called it a conflict; nothing here checked whether git agrees. */
  UNCHECKED: 'unchecked',
  /** `git merge-tree` found the same lines changed on both sides. */
  CONFIRMED: 'confirmed',
});

/** A filed catch-up counts as on file only while a loop still works it. */
export const WORKED_STATUSES = Object.freeze([REWORK, QUEUED, 'building', 'in review']);

/** How long a filed catch-up may sit before a pass stops being quiet about it. */
export const STALL_AFTER_MS = 24 * 60 * 60 * 1000;

/** The marker reason under his word for a conflict hand-off (the old relay's words). */
export function handOffReason(prNumber) {
  return `conflict hand-off on PR #${prNumber}`;
}

/** The catch-up ticket's name. */
export function catchUpName({ prNumber, branch, kind }) {
  const where = branch ? ` (${branch})` : '';
  return kind === KINDS.CONFIRMED
    ? `Resolve the merge conflict on PR #${prNumber}${where}`
    : `Find out why PR #${prNumber}${where} will not merge`;
}

/** A ticket's page address as the old relay wrote it: the tracker's API address. */
export function ticketAddress(apiUrl, id) {
  return `${String(apiUrl ?? '').replace(/\/+$/, '')}/tickets/${id}`;
}

const TRAIL = 'CONFLICT TICKET FILED:';
const TRAIL_RE = /CONFLICT TICKET FILED:\s*PR\s*#(\d+)\s*—\s*(\S+)/i;

/**
 * The newest `CONFLICT TICKET FILED:` line on the ticket for this PR, as
 * `{ id, url }`, or null. Anchored on the PR number, so a rebuilt PR files
 * its own ticket.
 */
export function findFiledCatchUp(comments, prNumber) {
  for (const c of newestFirst((comments ?? []).filter((x) => x && x.parent == null))) {
    const m = TRAIL_RE.exec(unescaped(c.body));
    if (!m || Number(m[1]) !== Number(prNumber)) continue;
    const url = m[2].replace(/[.,)]+$/, '');
    return { id: url.split('/').filter(Boolean).pop(), url };
  }
  return null;
}

/** The note on the waiting ticket that records the filing. Its first line is the one read back. */
export function filedNote({ id, url, prNumber, kind, refiledFrom = null }) {
  const work = kind === KINDS.CONFIRMED ? `Resolving the conflict on PR #${prNumber}` : `Finding out why PR #${prNumber} will not merge`;
  const again = refiledFrom
    ? ` The earlier catch-up, ticket ${refiledFrom.id}, was finished (it is in ${refiledFrom.status}), but \`main\` moved again and PR #${prNumber} conflicts again, so this is new work.`
    : '';
  return `${TRAIL} PR #${prNumber} — ${url}\n\n${work} is now ticket ${id} in WaveCenter's queue, which the build lane drains every pass.${again} This ticket stays in Ready to launch and needs nothing from you.\n\n(Automatic — relay merge step.)`;
}

/** A status as a person reads it: "Live", "Ready to launch". */
const shown = (s) => { const t = String(s ?? ''); return t ? t[0].toUpperCase() + t.slice(1) : t; };

/**
 * File a catch-up ticket, or is one already on file? `filedStatus` is the
 * status of the ticket the newest trail names ('' or null when it could not
 * be read). `open` is the queue's open tickets, so a ticket created whose
 * trail never posted is found by its name instead of filed twice. Answers
 * `{ act: 'file' | 'already-filed' | 'cannot-tell', filed, recorded, refiledFrom }`.
 */
export function filingPlan({ comments, prNumber, open, name, filedStatus }) {
  const trail = findFiledCatchUp(comments, prNumber);
  let refiledFrom = null;
  if (trail) {
    const status = statusOf(String(filedStatus ?? ''));
    if (!status) return { act: 'cannot-tell', filed: trail, recorded: true, refiledFrom: null };
    if (WORKED_STATUSES.includes(status)) return { act: 'already-filed', filed: trail, recorded: true, refiledFrom: null };
    refiledFrom = { ...trail, status: shown(status) };
  }
  const twin = (open ?? []).find((t) => t && String(t.name ?? '').trim() === name
    && WORKED_STATUSES.includes(statusOf(t))
    && !(refiledFrom && String(t.id).toUpperCase() === String(refiledFrom.id).toUpperCase()));
  if (twin) return { act: 'already-filed', filed: { id: String(twin.id), url: null }, recorded: false, refiledFrom };
  return { act: 'file', filed: null, recorded: false, refiledFrom };
}

/** "3 days", "26 hours", "40 minutes". */
export function ageText(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return 'an unknown time';
  const mins = Math.floor(n / 60000);
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'}`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

/**
 * A hand-off already said, met again: quiet, or stuck? Quiet while a filed
 * catch-up is younger than a day; stuck at once when nothing is filed, when
 * the marker's time cannot be read, or once a day has passed. `at` is the
 * time on the newest hand-off marker. Answers `{ stalled, why }`.
 */
export function stallCheck({ at, nowMs, filed, kind }) {
  if (!filed) return { stalled: true, why: 'no conflict ticket has been filed, so nothing is going to pick this up' };
  const then = Date.parse(String(at ?? ''));
  if (!Number.isFinite(then)) return { stalled: true, why: 'the hand-off carries no readable timestamp, so its age cannot be checked' };
  const age = Number(nowMs) - then;
  if (age < STALL_AFTER_MS) return { stalled: false };
  return {
    stalled: true,
    why: kind === KINDS.CONFIRMED
      ? `conflict ticket ${filed.id} has been open ${ageText(age)} without clearing this conflict`
      : `ticket ${filed.id} has been open ${ageText(age)} and nobody has established whether there is a conflict at all`,
  };
}

/** The stuck line for the end of the pass. */
export function stalledLine({ ticket, prNumber, filed, why, kind }) {
  const what = kind === KINDS.CONFIRMED
    ? `PR #${prNumber} has been waiting on a conflict resolution`
    : `PR #${prNumber} has been waiting for somebody to find out whether it conflicts at all`;
  const who = filed ? `filed as ${filed.url || filed.id}` : 'NOT filed anywhere — no actor exists for it';
  return `${ticket.id} ("${ticket.name}"): ${what} — ${who}. ${why}.`;
}

/** The heading over the stuck lines at the end of the pass. */
export function stalledHeadline(kinds) {
  const confirmed = kinds.includes(KINDS.CONFIRMED);
  const unchecked = kinds.includes(KINDS.UNCHECKED);
  if (confirmed && unchecked) return 'MERGES STILL NOT CLEARED — SOME ARE CONFLICTS, SOME ARE NOT';
  if (confirmed) return 'CONFLICTS STILL UNRESOLVED';
  return 'MERGES STILL BLOCKED — THE CHECK NEVER RAN';
}

/**
 * The note on the waiting ticket when his merge word meets a conflict.
 * Names who acts next: the filed ticket, or, when filing failed, nobody.
 */
export function handOffNote({ wordId, pr, filed, who = 'Dane' }) {
  const next = filed
    ? `Whether there is anything to resolve is still unknown — the local check did not run. Finding out is now ticket ${filed.id} (${filed.url}) in WaveCenter's queue, which the build lane drains every pass. Once that branch is caught up and its checks are green, this merges on a later pass.`
    : 'Whether there is anything to resolve is still unknown — the local check did not run. **Nothing is currently working on it**: filing the catch-up ticket did not succeed, so no build pass will pick this up and this PR will not merge on its own. The next relay pass tries the filing again.';
  return [
    'This ticket was not able to merge on the last attempt, because GitHub reported that the branch conflicts with newer work on `main`, and no local check was attempted.',
    next,
    `Your merge command (comment ${wordId}) still stands: you do not need to say "merge" again. Nothing was merged and nothing was changed; the ticket stays Ready to launch.`,
    pr.url,
    `(Automatic — relay merge step, authorized by ${who}'s comment ${wordId}.)`,
  ].join('\n\n');
}

/**
 * The catch-up ticket's description, written for the build pass that claims
 * it. `ahead` ({ mergedNumber, files }) when it is filed right after a merge,
 * before his word; `wordId` when his merge word is already given.
 */
export function catchUpBody({ waiting, pr, branch, kind, wordId = null, ahead = null, who = 'Dane' }) {
  const confirmed = kind === KINDS.CONFIRMED;
  const where = branch || 'the branch';
  const files = ahead?.files?.length ? `, in: ${ahead.files.map((f) => `\`${f}\``).join(', ')}` : '';
  const what = ahead
    ? `\`git merge-tree\` on the relay machine says this branch and \`main\` have both changed the same lines${files}. It checked against \`main\` as it stood right after PR #${ahead.mergedNumber} merged, so the overlap may come from that merge or an earlier one. That was an in-memory merge: nothing was resolved, and the branch was not touched.`
    : 'GitHub reported that the branch conflicts with newer work on `main`, and no local check was attempted.';
  const scope = confirmed
    ? `Catch \`${where}\` up with \`main\`, resolve the overlap by hand, and push. Nothing else — this is not a licence to change what the PR does.`
    : `FIRST find out whether \`${where}\` and \`main\` actually conflict — the relay never established that. Then act on the answer: if they do overlap, resolve it by hand and push; if they do not, catch the branch up and push. Nothing else — this is not a licence to change what the PR does.`;
  const criteria = confirmed
    ? ['- [ ] The branch merges cleanly into `main` (`git merge origin/main` on the branch, no conflict markers left anywhere)']
    : [
      `- [ ] The question is answered out loud first: run \`git merge-tree --write-tree origin/main origin/${where}\` (exit 0 means git found nothing to resolve) and say in a comment what it found`,
      '- [ ] The branch merges cleanly into `main` — resolve an overlap only if there turns out to be one; no conflict markers left anywhere',
    ];
  return [
    '## What is wrong', '', what, '',
    ahead
      ? 'The relay never resolves a conflict blind, so it filed this the moment it found the overlap, while the pull request waits in Ready to launch, instead of guessing.'
      : 'The relay never resolves a conflict blind, so it filed this instead of guessing.',
    '', '## The branch', '',
    `- PR: ${pr.url}`,
    branch ? `- Branch: \`${branch}\`` : '- Branch: read it off the PR.',
    `- Waiting ticket: ${waiting.url} — "${waiting.name}"`,
    '', '## Scope', '', scope, '',
    '## Acceptance criteria', '',
    ...criteria,
    '- [ ] Only ordinary pushes — merge `origin/main` in, never rebase-and-force',
    `- [ ] CI is green on PR #${pr.number}`,
    `- [ ] Nothing on ${waiting.url} is changed — its status stays Ready to launch`,
    '',
    ...(wordId
      ? [`## Do NOT ask ${who} to say "merge" again`, '', `${who} already authorized it (comment ${wordId} on ${waiting.url}). The relay's marker under it is re-decided every pass, so the next relay pass merges on that original word the moment this branch is clean and green.`]
      : [`## Do NOT ask ${who} for anything`, '', `${who} has not said "merge" on ${waiting.url} yet. This was filed the moment \`main\` moved, so the branch is clean and green before the word comes, instead of the conflict surfacing then. That ticket, its status and the word stay ${who}'s.`]),
    '', '## How to test', '',
    `1. \`gh pr view ${pr.number} --json mergeable,mergeStateStatus\` — mergeable, not CONFLICTING.`,
    ahead
      ? `2. \`git fetch origin && git merge-tree --write-tree origin/main origin/${where}\` — exits 0 (git finds nothing left to resolve).`
      : `2. \`npm run wavecenter -- relay --dry-run\` — the line for ${waiting.id} says it would merge, not refuse.`,
  ].join('\n');
}

// ── The check after a merge ────────────────────────────────────────────────

const OID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/**
 * What `git merge-tree --write-tree --name-only --no-messages` said:
 * `{ kind: 'clean' | 'conflict' | 'cannot-tell', files, reason }`. Its exit
 * code alone is not enough (it exits 1 for a conflict AND for a branch it
 * cannot find): a real answer prints the merged tree's id first.
 */
export function readMergeTree(result) {
  const lines = String(result?.stdout ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (!OID.test(lines[0] ?? '')) {
    return { kind: 'cannot-tell', files: [], reason: `the in-memory merge failed (${String(result?.stderr ?? '').trim().slice(0, 200) || `exit ${result?.status ?? 'unknown'}`})` };
  }
  if (result.status === 0) return { kind: 'clean', files: [], reason: '' };
  if (result.status === 1) return { kind: 'conflict', files: lines.slice(1), reason: '' };
  return { kind: 'cannot-tell', files: [], reason: `the in-memory merge exited ${result.status}` };
}

/** The `git merge-tree` call for one branch, after a fetch. Read-only: nothing is checked out, written or pushed. */
export function mergeTreeArgs(base, branch) {
  return ['merge-tree', '--write-tree', '--name-only', '--no-messages', `origin/${base}`, `origin/${branch}`];
}

/** The old relay's sentence for a branch git merges cleanly while GitHub may still call it conflicting. */
export function cleanSentence({ base, branch, github }) {
  const said = String(github ?? '').toUpperCase();
  const flagged = said === 'CONFLICTING' || said === 'DIRTY';
  return flagged
    ? `GitHub reports this branch as ${said}, but git merges ${base} into ${branch} cleanly (merge-tree exit 0). The two sources disagree, so no conflict is claimed — his merge word catches the branch up before it merges`
    : `git merges ${base} into ${branch} cleanly (merge-tree exit 0) — no conflict; his merge word catches the branch up before it merges`;
}

/** The sentence for a conflict git found; "GitHub and git agree" only when GitHub said so too. */
export function conflictSentence({ files, github }) {
  const said = String(github ?? '').toUpperCase();
  const list = files.length ? ` (${files.join(', ')})` : '';
  return said === 'CONFLICTING' || said === 'DIRTY'
    ? `the branch conflicts with newer work on main — GitHub and git agree${list}`
    : `the branch conflicts with newer work on main — git merge-tree says so${list}; GitHub has not said so yet (it reads ${said || 'nothing'})`;
}

/** Is a filed catch-up still with the loops (it owns the branch)? */
export const isWorked = (status) => WORKED_STATUSES.includes(statusOf(status));
