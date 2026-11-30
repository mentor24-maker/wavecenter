/**
 * WaveCenter's own door (scripts/door/record.mjs, WC-284) writes the
 * `PR opened:` and `REVIEW:` lines; today's door (`npm run clickup`) still
 * reads them: `get`'s `pr:` and `rounds:` lines, the Ready-to-launch gate,
 * the relay's merge and the Reporting page's human-hours count. This test
 * hands the exact comments the new door posts (its writer plus its machine
 * line; scripts/door/record.test.mjs pins that the commands post exactly
 * these) to today's own readers, shaped the way today's door sees a
 * tracker comment.
 *
 * It lives here, not in scripts/door/, because the door's files never name
 * the old copy (the guard in scripts/door/tracker.test.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { prOpenedText, verdictText } from '../door/record.mjs';
import { stamped } from '../door/write.mjs';
import { findPullRequest, prTrailLanded, readyToLaunchGate, sendBackRounds } from '../../loop/scripts/lib/loopTrail.mjs';

const { findHumanHours } = createRequire(import.meta.url)('../../loop/lib/humanHours.js');

/** A comment the way today's door hands it to its readers. */
const today = (id, text, minute) => ({ id: String(id), comment_text: stamped(text), date: String(Date.UTC(2026, 10, 29, 12, minute)) });

test('today\'s readers read the new door\'s "PR opened" line and its estimate', () => {
  const comments = [today(1, prOpenedText('https://github.com/o/r/pull/12', 'Why that estimate: a module and tests', { humanHours: 2.5 }), 1)];
  assert.deepEqual(findPullRequest(comments), { url: 'https://github.com/o/r/pull/12', owner: 'o', repo: 'r', number: 12, commentId: '1' });
  assert.equal(prTrailLanded(comments, 12).ok, true);
  assert.equal(findHumanHours(comments), 2.5);

  // A later PR on the same ticket (a rework that reopened) is the one read.
  comments.push(today(2, prOpenedText('https://github.com/o/r/pull/13', '', { humanHours: 4 }), 2));
  assert.equal(findPullRequest(comments).number, 13);
  assert.equal(findHumanHours(comments), 4);
});

test('today\'s gate and round count read the new door\'s verdicts', () => {
  const comments = [today(1, prOpenedText('https://github.com/o/r/pull/12'), 1)];
  assert.equal(readyToLaunchGate(comments).ok, false);
  comments.push(today(2, verdictText(false, 'a test is missing'), 2));
  assert.equal(sendBackRounds(comments), 1);
  assert.equal(readyToLaunchGate(comments).ok, false);
  comments.push(today(3, verdictText(true, 'all green'), 3));
  assert.equal(readyToLaunchGate(comments).ok, true);
  assert.equal(sendBackRounds(comments), 1);
  comments.push(today(4, verdictText(false, 'main moved: conflict'), 4));
  assert.equal(readyToLaunchGate(comments).ok, false);
  assert.equal(sendBackRounds(comments), 2);
});
