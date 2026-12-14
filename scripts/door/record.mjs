/**
 * Recording a pull request and a review verdict, on WaveCenter's own door
 * (WC-284): `pr-opened` and `verdict`.
 *
 * Both write one line other steps read back, so the shapes are fixed:
 *
 *   PR opened: https://github.com/<owner>/<repo>/pull/<n>     (pr-opened)
 *   Human-hours estimate: <N>                                 (its second line, --human-hours)
 *   REVIEW: PASSED — <why>                                    (verdict --pass)
 *   REVIEW: sent back to Rework — <why>                       (verdict --fail)
 *
 * `get`'s `pr:` and `rounds:` lines, the review gate that lets a ticket into
 * `Ready to launch`, the relay's merge and the Reporting page's human-hours
 * count all read these lines, so the writer here keeps them byte for byte.
 * A comment the door posts also ends with its `[machine]` line (write.mjs),
 * which none of those readers mind: each finds its own line anywhere in the
 * comment, and the verdict line stays the comment's first.
 *
 * Written for WaveCenter, talking to the tracker only through its API
 * (scripts/door/tracker.mjs: `GET /tickets/<id>`, `POST /tickets/<id>/comments`),
 * and to GitHub through `gh`, as today. The options, the lines printed and
 * the exit codes are those of the old door's `pr-opened` and
 * `verdict`, so the later switch of the skills is a change of one word:
 *
 *   pr-opened --task WC-<n> --pr <url|number> [--repo owner/name] [--if-missing] [--human-hours <N>] [--body-file <f|->]
 *       `Task WC-<n>: PR #<n> recorded (<url>), read back and parsed by the gate's own reader.`
 *       `Task WC-<n>: human-hours estimate <N> recorded and read back.`
 *       Exit 0 recorded (or already recorded, with --if-missing); 1 a read or
 *       write failed, or what reads back is not what was written; 2 a usage
 *       mistake or an estimate outside more-than-0-to-200 in whole or half
 *       hours, nothing written; 4 the PR body has no link back to the ticket,
 *       nothing written, and the exact line to add is printed.
 *
 *   verdict --task WC-<n> --pass|--fail --if-status "In review" [--commit <40-hex>] [--body-file <f|->] [--no-guard] [--fourth-round-anyway]
 *       `Task WC-<n>: verdict PASSED recorded as comment <c>, verified through the Ready-to-launch gate itself.`
 *       `Task WC-<n>: verdict sent back (round <r>) recorded as comment <c>, ...`
 *       Records the verdict only. The review pass then moves the ticket
 *       itself: `ask --status "Ready to launch"` on a pass (which refuses
 *       unless the newest verdict is a PASS), `status --status Rework` on a
 *       send-back. Exit 0 recorded and read back; 1 a read or write failed,
 *       or the verdict does not read back as written; 2 a usage mistake, or a
 *       send-back with no reason; 3 the ticket is no longer in --if-status
 *       (it moved while it was reviewed), or the send-back would be the
 *       fourth (three rounds mean the spec is wrong: ask Dane instead).
 *       `--commit` (WC-355) is the commit the review read; a PASS on a ticket
 *       with a recorded PR must carry it (exit 2 otherwise), and it is
 *       written as a `Reviewed commit: <id>` line, which the relay's merge
 *       gate reads. A bad id, a note with its own such line, `--commit` on a
 *       send-back or on a ticket with no PR: exit 2. The PR's head on GitHub
 *       is not that commit (pushed since the review): exit 3. Nothing
 *       written in any of those.
 */
import { spawnSync } from 'node:child_process';
import { recordedPr, sendBacks, trailOf } from './read.mjs';
import { shown } from './move.mjs';
import { statusOf } from './statuses.mjs';
import { reviewGate } from './waiting.mjs';
import { stamped } from './write.mjs';

export const RECORD_COMMANDS = Object.freeze(['pr-opened', 'verdict']);

export const RECORD_USAGE = `  pr-opened --task WC-<n> --pr <url|number> [--repo owner/name] [--if-missing] [--human-hours <N>] [--body-file <f|->]
                                                      record the PR on its ticket, read back
  verdict --task WC-<n> --pass|--fail --if-status "In review" [--commit <40-hex>] [--body-file <f|->] [--no-guard] [--fourth-round-anyway]
                                                      record the review verdict, read back`;

/** The most hours one pull request may claim; more means the slice was too big. */
export const HUMAN_HOURS_MAX = 200;

/** The send-back round at which the loop stops sending back and asks Dane. */
export const ESCALATE_AT_ROUND = 4;

/**
 * A `--human-hours` value: whole or half hours, more than 0, at most 200.
 * Answers `{ hours }` or `{ problem }` in plain words.
 */
export function readHumanHours(raw) {
  const text = String(raw ?? '').trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return { problem: `"${text}" is not a number of hours (use e.g. 6 or 2.5)` };
  const hours = Number(text);
  if (!(hours > 0)) return { problem: 'the estimate must be more than 0 hours' };
  if (hours > HUMAN_HOURS_MAX) return { problem: `the estimate must be at most ${HUMAN_HOURS_MAX} hours (a bigger job should have been split)` };
  if (!Number.isInteger(hours * 2)) return { problem: 'the estimate is in whole or half hours (e.g. 6 or 2.5)' };
  return { hours };
}

const HOURS_LINE = /^\s*Human-hours estimate:\s*(\d+(?:\.\d+)?)\s*$/im;

/** The `PR opened:` comment as posted (before the machine line). */
export function prOpenedText(prUrl, extra, { humanHours = null } = {}) {
  const tail = String(extra ?? '').trim();
  const hours = humanHours == null ? '' : `\nHuman-hours estimate: ${humanHours}`;
  return `PR opened: ${prUrl}${hours}${tail ? `\n\n${tail}` : ''}`;
}

/** The verdict comment as posted (before the machine line). Its first line is what the board shows. */
export function verdictText(passed, note, { commit = null } = {}) {
  const tail = String(note ?? '').trim();
  const first = `${passed ? 'REVIEW: PASSED' : 'REVIEW: sent back to Rework'}${tail ? ` — ${tail}` : ''}`;
  return commit ? `${first}\n\nReviewed commit: ${commit}` : first;
}

/** The commit a verdict comment names on its `Reviewed commit:` line, or null. */
export function reviewedCommitOf(body) {
  const m = /^\s*Reviewed commit:\s*([0-9a-f]{40})\s*$/im.exec(String(body ?? ''));
  return m ? m[1].toLowerCase() : null;
}

/** The estimate on the newest `PR opened:` comment in the trail, or null. */
export function recordedHours(trail) {
  const pr = recordedPr(trail);
  if (!pr) return null;
  const comment = trail.find((c) => String(c.id) === pr.comment);
  const m = HOURS_LINE.exec(String(comment?.body ?? ''));
  if (!m) return null;
  const read = readHumanHours(m[1]);
  return read.problem ? null : read.hours;
}

/**
 * A `--pr` value: a GitHub pull-request address, or a bare number in
 * `repo` (the `--repo` given, else WaveCenter's own). Answers
 * `{ repo, number, url }` or `{ problem }`.
 */
export function readPr(raw, repo) {
  const text = String(raw ?? '').trim();
  const m = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/.exec(text);
  let where = repo || null;
  let number;
  if (m) {
    where = where || `${m[1]}/${m[2]}`;
    number = Number(m[3]);
  } else if (/^\d+$/.test(text)) {
    if (!where) return { problem: '--pr got a bare number, so --repo owner/name is needed.' };
    number = Number(text);
  } else {
    return { problem: `--pr got "${raw}", which is neither a GitHub pull-request URL nor a number.` };
  }
  return { repo: where, number, url: `https://github.com/${where}/pull/${number}` };
}

const COMMIT_ID = /^[0-9a-f]{40}$/i;
const REVIEWED_COMMIT_LINE = /^\s*Reviewed commit:/im;

/**
 * A `--commit` value: the 40-character id of the commit the review read
 * (WC-355). The relay merges only when the newest PASS names it
 * (`^Reviewed commit:\s*<40 hex>`). Answers `{ commit }` (lower case) or
 * `{ problem }`.
 */
export function readReviewedCommit(raw) {
  const text = String(raw ?? '').trim();
  if (!COMMIT_ID.test(text)) return { problem: `"${text}" is not a 40-character commit id (run \`git fetch\`, then \`git rev-parse origin/<pr-branch>\`: the PR branch's commit, not the worktree HEAD after a merge of main)` };
  return { commit: text.toLowerCase() };
}

const escapeRe = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Does a PR body link to THIS ticket? A tracker link, `/t/WC-<n>` (its page)
 * or `/tickets/WC-<n>` (its API), on the tracker's port, whatever the host:
 * one tracker is reached as `mac-mini.local` from the MacBook and
 * `127.0.0.1` on the Mini. WC-12 is never read as WC-123.
 */
export function bodyNamesTicket(body, id, pageUrl) {
  let port = '';
  let path = '';
  try {
    const u = new URL(pageUrl);
    port = u.port;
    path = u.pathname.replace(/\/+$/, '');
  } catch { /* no address: any host without a port */ }
  const portRe = port ? `:${escapeRe(port)}(?!\\d)` : '(?!:)';
  const re = new RegExp(`https?:\\/\\/[^\\s/:?#<>()\\[\\]]+${portRe}${escapeRe(path)}\\/(?:t|tickets)\\/${escapeRe(id)}(?!\\d)`, 'i');
  return re.test(String(body ?? ''));
}

/** The line a PR body carries to name its ticket: its page, which Dane can open. */
export function ticketLine(id, pageUrl) {
  return `Ticket: ${String(pageUrl).replace(/\/+$/, '')}/t/${id}`;
}

/**
 * A pull request's body and address from GitHub, through `gh`:
 * `{ ok, body, url }` or `{ ok: false, problem }`. Never a guess.
 */
export function githubPrView(repo, number) {
  const view = spawnSync('gh', ['pr', 'view', String(number), '--repo', repo, '--json', 'body,url,headRefOid'], { encoding: 'utf8' });
  if (view.error) return { ok: false, problem: `gh could not be run (${view.error.code || view.error.message})` };
  if (view.status !== 0) return { ok: false, problem: String(view.stderr || '').trim().slice(0, 300) || `gh exited ${view.status}` };
  try {
    const json = JSON.parse(view.stdout);
    return { ok: true, body: String(json.body ?? ''), url: json.url ?? null, head: json.headRefOid ?? null };
  } catch {
    return { ok: false, problem: 'gh returned non-JSON' };
  }
}

/** `pr-opened`: check the PR names its ticket, post the line, read it back. */
export async function runPrOpened({ id, pr, humanHours = null, ifMissing = false, extra = '', tracker, door, out, err, prView = githubPrView }) {
  const view = prView(pr.repo, pr.number);
  if (!view.ok) { err(`Could not read PR #${pr.number} from ${pr.repo}: ${view.problem}`); err('Nothing was written.'); return 1; }
  if (!bodyNamesTicket(view.body, id, door.pageUrl)) {
    err('');
    err(`PR #${pr.number} has no link back to this ticket in its body, so nothing was written.`);
    err('Add this line to the PR body and run again:');
    err(`  ${ticketLine(id, door.pageUrl)}`);
    err('');
    return 4;
  }

  if (ifMissing) {
    const before = await tracker.getTicket(id);
    if (!before.ok) { err(`could not read ${id}: ${before.problem}. Nothing was written.`); return 1; }
    if (!Array.isArray(before.body?.comments)) { err(`${id} came back without its comments, so whether the PR is recorded is unknown. Nothing was written.`); return 1; }
    const found = recordedPr(trailOf(before.body));
    if (found && found.number === pr.number) {
      out(`Task ${id}: PR #${pr.number} is already recorded — nothing written.`);
      return 0;
    }
  }

  const posted = await tracker.postComment(id, stamped(prOpenedText(pr.url, extra, { humanHours })));
  if (!posted.ok) { err(`NOT recorded: the "PR opened" line on ${id}: ${posted.problem}`); return 1; }
  const read = await tracker.getTicket(id);
  if (!read.ok) { err(`The "PR opened" line was sent to ${id} but could not be read back, so it is not known to have saved: ${read.problem}`); return 1; }
  const trail = trailOf(read.body);
  const found = recordedPr(trail);
  if (!found) { err(''); err(`The "PR opened" trail did NOT land: no "PR opened: <url>" line is readable on ${id}. Fix the comment by hand before handing this to review.`); err(''); return 1; }
  if (found.number !== pr.number) {
    err('');
    err(`The "PR opened" trail did NOT land: the newest "PR opened:" line on ${id} points at PR #${found.number}, not #${pr.number}. Fix the comment by hand before handing this to review.`);
    err('');
    return 1;
  }
  if (humanHours != null && recordedHours(trail) !== humanHours) {
    err('');
    err(`The PR was recorded, but the human-hours estimate (${humanHours}) does NOT read back from it. Fix the comment by hand.`);
    err('');
    return 1;
  }
  out(`Task ${id}: PR #${pr.number} recorded (${pr.url}), read back and parsed by the gate's own reader.`);
  if (humanHours != null) out(`Task ${id}: human-hours estimate ${humanHours} recorded and read back.`);
  return 0;
}

/** One line per earlier send-back, oldest first, for the card that asks Dane instead. */
export function roundLines(trail) {
  return trail
    .filter((c) => /^\s*REVIEW:\s*sent back to Rework\b/i.test(String(c.body ?? '')))
    .map((c, i) => {
      const first = String(c.body ?? '').replace(/^\s*REVIEW:\s*sent back to Rework\s*(—|-)?\s*/i, '').split('\n')[0].trim();
      return `round ${i + 1}: ${first || '(no reason recorded)'}`;
    });
}

/** `verdict`: guarded on the status, the fourth send-back refused, posted, read back through the gate. */
export async function runVerdict({ id, passed, ifStatus = null, note = '', commit = null, fourthRoundAnyway = false, tracker, out, err, prView = githubPrView }) {
  if (commit && !passed) { err('NOTHING WRITTEN: --commit goes on --pass only; a send-back names no commit.'); return 2; }
  if (REVIEWED_COMMIT_LINE.test(String(note ?? ''))) {
    err('NOTHING WRITTEN: the note has its own "Reviewed commit:" line. Drop it: --commit writes that line, checked against the pull request.');
    return 2;
  }
  const before = await tracker.getTicket(id);
  if (!before.ok) { err(`could not read ${id}: ${before.problem}. Nothing was written.`); return 1; }
  if (ifStatus) {
    const was = before.body?.status ?? '?';
    if (statusOf(was) !== ifStatus) {
      err('');
      err(`NOTHING WRITTEN: expected "${shown(ifStatus)}", the ticket is now "${was}". It moved while you were reviewing.`);
      err(`Stand down: re-read with \`comments --task ${id}\` and \`get --task ${id}\`, then take the next task.`);
      err('');
      return 3;
    }
  }
  const text = String(note ?? '').trim();
  if (passed) {
    if (!Array.isArray(before.body?.comments)) { err(`${id} came back without its comments, so whether a pull request is recorded is unknown. Nothing was written.`); return 1; }
    const pr = recordedPr(trailOf(before.body));
    if (!pr && commit) { err(`NOTHING WRITTEN: ${id} has no recorded pull request, so there is no commit to review. Drop --commit.`); return 2; }
    if (pr && !commit) {
      err('');
      err(`NOTHING WRITTEN: a PASS on ${id} (PR #${pr.number}) must name the commit it reviewed, or the relay refuses to merge it.`);
      err('Run this after `git fetch`, naming the PR branch\'s commit (not the worktree HEAD after a merge of main):');
      err(`  npm run wavecenter -- verdict --task ${id} --pass --if-status "In review" --commit "$(git rev-parse origin/<pr-branch>)" --body-file -`);
      err('');
      return 2;
    }
    if (pr) {
      const repo = /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/pull\//.exec(pr.url)?.[1];
      const view = repo ? prView(repo, pr.number) : { ok: false, problem: `the recorded address ${pr.url} is not a GitHub pull request` };
      if (!view.ok) { err(`Could not read PR #${pr.number} from GitHub to check the commit: ${view.problem}. Nothing was written.`); return 1; }
      if (!view.head) { err(`GitHub did not say which commit PR #${pr.number} is at, so ${commit} cannot be checked. Nothing was written.`); return 1; }
      if (String(view.head).toLowerCase() !== commit) {
        err('');
        err(`NOTHING WRITTEN: PR #${pr.number} is now at ${view.head}, not the ${commit} you reviewed. Something was pushed after the review.`);
        err(`Stand down: re-read the new commits, and review again from \`get --task ${id}\`.`);
        err('');
        return 3;
      }
    }
  }
  if (!passed) {
    if (!Array.isArray(before.body?.comments)) { err(`${id} came back without its comments, so its send-back count is unknown. Nothing was written.`); return 1; }
    const history = trailOf(before.body);
    const round = sendBacks(history) + 1;
    if (round >= ESCALATE_AT_ROUND && !fourthRoundAnyway) {
      err('');
      err(`NOTHING WRITTEN: this would be send-back round ${round}, and the loop escalates at ${ESCALATE_AT_ROUND}.`);
      err('Three rounds means the spec is wrong, not the build. Ask Dane instead:');
      for (const line of roundLines(history)) err(`  ${line}`);
      err('');
      err(`  npm run wavecenter -- ask --task ${id} --status "Needs your input" --body-file -`);
      err('Offer him named options (respec / split / drop). --fourth-round-anyway overrides, on the record.');
      err('');
      return 3;
    }
    if (!text) { err(''); err('NOTHING WRITTEN: a send-back needs a reason (--body-file -). Its first line is what the board shows.'); err(''); return 2; }
  }

  const posted = await tracker.postComment(id, stamped(verdictText(passed, text, { commit })));
  if (!posted.ok) { err(`NOT recorded: the verdict on ${id}: ${posted.problem}`); return 1; }
  const commentId = posted.body?.id;
  if (commentId == null) { err(`The verdict on ${id} was sent, but the tracker answered without its id, so it is not known to have saved.`); return 1; }
  const read = await tracker.getTicket(id);
  if (!read.ok) { err(`Verdict ${commentId} was posted on ${id} but could not be read back, so it is not known to have saved: ${read.problem}`); return 1; }
  const trail = trailOf(read.body);
  if (!trail.some((c) => String(c.id) === String(commentId))) { err(''); err(`The verdict did NOT land: comment ${commentId} is not on ${id} when it is read back.`); err(''); return 1; }
  const gate = reviewGate(trail);
  if (commit) {
    const landed = reviewedCommitOf(trail.find((c) => String(c.id) === String(commentId))?.body);
    if (landed !== commit) { err(''); err(`The PASS posted, but its "Reviewed commit:" line does NOT read back as ${commit} (read: ${landed ?? 'none'}).`); err(''); return 1; }
  }
  if (passed && !gate.ok) { err(''); err(`The PASS verdict posted but does NOT read back as a pass: ${gate.why}.`); err(''); return 1; }
  if (!passed && gate.ok) { err(''); err('A send-back posted, but the newest verdict still reads as a PASS. Check the ticket by eye.'); err(''); return 1; }
  const rounds = sendBacks(trail);
  out(`Task ${id}: verdict ${passed ? 'PASSED' : `sent back (round ${rounds})`} recorded as comment ${commentId}, verified through the Ready-to-launch gate itself.`);
  if (!passed) {
    out(`Next: npm run wavecenter -- status --task ${id} --status Rework --if-status "In review"`);
    if (rounds + 1 >= ESCALATE_AT_ROUND) out(`NOTE: a further send-back would be round ${rounds + 1} — the loop escalates to Dane at ${ESCALATE_AT_ROUND}.`);
  }
  return 0;
}
