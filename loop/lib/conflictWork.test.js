'use strict';

// SP-406's test, ported to WaveCenter's old copy of the loop (WC-302).

const test = require('node:test');
const assert = require('node:assert/strict');
test('catchUpClosePlan: a ticket whose OWN PR merged under another ticket closes too, never an earlier round or a next slice (SP-406)', () => {
  const { catchUpClosePlan, fixupLiveNote } = require('./conflictWork.js');
  // WC-215's shape: a catch-up ticket whose PR opened: line names PR #183, merged under WC-192.
  const own = { url: 'https://github.com/o/r/pull/183', owner: 'o', repo: 'r', number: 183 };
  const merged = { state: 'MERGED', mergedAt: '2026-11-24T17:00:00Z' };
  for (const status of ['rework', 'queued', 'building', 'in review']) {
    const p = catchUpClosePlan({ status, ownPr: own, unstuck: null, live: merged });
    assert.equal(p.act, 'close', status);
    assert.equal(p.pr, own, 'the answer names the PR it is about');
  }
  assert.match(catchUpClosePlan({ status: 'in review', ownPr: own, unstuck: null, live: merged }).why, /^PR #183, its own pull request, is merged$/);
  // His statuses are still his.
  for (const status of ['ready to launch', 'needs your input', 'live']) {
    assert.equal(catchUpClosePlan({ status, ownPr: own, unstuck: null, live: merged }).act, 'not-mine', status);
  }
  // Open, closed unmerged, or unread: never closed.
  assert.equal(catchUpClosePlan({ status: 'in review', ownPr: own, unstuck: null, live: { state: 'OPEN' } }).act, 'open');
  assert.equal(catchUpClosePlan({ status: 'in review', ownPr: own, unstuck: null, live: { state: 'CLOSED' } }).act, 'open');
  const unread = catchUpClosePlan({ status: 'in review', ownPr: own, unstuck: null, live: null });
  assert.equal(unread.act, 'cannot-tell');
  assert.equal(unread.pr, own, 'the caller asks GitHub about its own PR');
  // An earlier round's merge, or a next slice to build: left alone (exit 4), never Live.
  assert.equal(catchUpClosePlan({ status: 'in review', ownPr: own, unstuck: null, live: merged, earlierRound: true }).act, 'not-catch-up');
  assert.equal(catchUpClosePlan({ status: 'queued', ownPr: own, unstuck: null, live: merged, nextSlice: true }).act, 'not-catch-up');
  // Neither flag touches a catch-up ticket with no PR of its own.
  const unstuck = { url: 'https://github.com/o/r/pull/212', owner: 'o', repo: 'r', number: 212 };
  assert.equal(catchUpClosePlan({ status: 'in review', ownPr: null, unstuck, live: merged, nextSlice: true }).act, 'close');

  const note = fixupLiveNote({ unstuck: null, own, mergedAt: '11/24, 10:00 AM MT', from: 'in review' });
  assert.match(note, /^CLOSED, WORK ALREADY LIVE: PR #183 \(https:\/\/github\.com\/o\/r\/pull\/183\), this ticket's own pull request, was merged into main at 11\/24, 10:00 AM MT/);
  assert.match(note, /moved from "in review" to Live by itself \(SP-406\)\.$/);
  assert.doesNotMatch(note, /Your move/);
});
