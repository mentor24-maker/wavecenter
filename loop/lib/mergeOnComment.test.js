'use strict';

// SP-406's tests, ported to WaveCenter's old copy of the loop (WC-302). Only
// the SP-406 cases: this copy never carried Spirality's full test file.

const test = require('node:test');
const assert = require('node:assert/strict');

const OPERATOR = 48012725;
const AGENT = 99999999;

let nextId = 1;
function c(t, userId, text) {
  return { id: String(nextId++), date: String(1000 + t), user: { id: userId }, comment_text: text };
}

const PR_URL = 'https://github.com/mentor24-maker/starcaster/pull/362';
const prOpened = (t) => c(t, AGENT, `PR opened: ${PR_URL}\n\nBuilt in worktree .claude/worktrees/x.`);
const reviewPassed = (t) => c(t, AGENT, 'REVIEW PASSED (loop-review, 2026-08-22) — promoted to Ready to launch.');

// ---------- its own PR merged with no word of his: finish it anyway (SP-406)

require('node:test').describe('unaskedMergePlan: a Ready to launch ticket whose own PR merged elsewhere is finished (SP-406)', () => {
  const { unaskedMergePlan, isMergeRecordFor, mergeRecordedInEarlierRound, mergeRecordedOnTicket, findPullRequest: ownPrOf, mergeDecision: decide } = require('./mergeOnComment.js');
  const { mergeDestination } = require('./nextSlice.js');
  const LIVE = mergeDestination('## Goal\nship it');
  const MERGED = { state: 'MERGED', mergedAt: '2026-11-24T17:00:00Z', baseRefName: 'main' };
  // WC-215's shape: its PR opened: line names PR #362, merged under another ticket's merge word.
  const opened = prOpened(0);
  const pass = reviewPassed(10);
  const comments = [opened, pass];
  const ownPr = ownPrOf(comments);
  const plan = (over = {}) => unaskedMergePlan({ ownPr, prJson: MERGED, comments, dest: LIVE, mergedAtLabel: '11/24, 10:00 AM MT', ...over });

  test('no merge word of his on it: mergeDecision ignores it, and the plan finishes it to Live', () => {
    assert.equal(decide({ status: 'Ready to launch', comments, operatorId: OPERATOR }).act, 'ignore');
    const p = plan();
    assert.equal(p.act, 'finish');
    assert.equal(p.mergedAt, '2026-11-24T17:00:00Z');
    assert.match(p.body, /^Merged elsewhere: PR #362 \(https:\/\/github\.com\/mentor24-maker\/starcaster\/pull\/362\), this ticket's own pull request, was merged into main at 11\/24, 10:00 AM MT, with no merge word from /);
    assert.match(p.body, /This ticket is now Live/);
    assert.doesNotMatch(p.body, /Your move|move it by hand/);
    assert.ok(isMergeRecordFor(p.body, 362), 'its own note reads as a merge record, so it is never recorded twice as new');
  });

  test('a "Next slice:" line sends it back to Queued, never Live', () => {
    const p = plan({ dest: mergeDestination('## Goal\nslice one\n\nNext slice: the import step') });
    assert.equal(p.act, 'finish');
    assert.match(p.body, /goes back to Queued for the next build pass/);
  });

  test('an open PR, a closed one, or one GitHub could not read is left exactly where it is', () => {
    assert.equal(plan({ prJson: { state: 'OPEN' } }).act, 'open');
    assert.equal(plan({ prJson: { state: 'CLOSED' } }).act, 'open');
    assert.equal(plan({ prJson: null }).act, 'cannot-tell');
    assert.equal(plan({ prJson: { state: '' } }).act, 'cannot-tell');
    assert.equal(plan({ ownPr: null }).act, 'none');
  });

  test('a merge recorded here in an earlier round, with a review since, is an earlier slice: left alone', () => {
    const record = c(5, AGENT, `Merged: PR #362 (${PR_URL}) squash-merged into main at 2026-11-20T10:00:00Z, on your comment 4.\n\nThis ticket goes back to Queued for the next build pass.`);
    const later = [opened, reviewPassed(1), record, reviewPassed(20)];
    assert.equal(mergeRecordedInEarlierRound({ comments: later, prNumber: 362 }), true);
    assert.equal(plan({ comments: later }).act, 'earlier-round');
    // The relay's own merge whose move did not stick: recorded, no review since, so finished.
    const stuck = [opened, reviewPassed(1), record];
    assert.equal(mergeRecordedInEarlierRound({ comments: stuck, prNumber: 362 }), false);
    assert.equal(plan({ comments: stuck }).act, 'finish');
    // A record for a different PR is not this one's.
    assert.equal(mergeRecordedInEarlierRound({ comments: [record, reviewPassed(20)], prNumber: 36 }), false);
  });

  test('for fixup-live and ask, ANY merge record of its own PR is a later round, newer verdict or not', () => {
    const record = c(5, AGENT, `Merged: PR #362 (${PR_URL}) squash-merged into main at 2026-11-20T10:00:00Z, on your comment 4.\n\nThis ticket goes back to Queued for the next build pass.`);
    // The shape review reproduced: merged, back in Queued, no verdict since.
    assert.equal(mergeRecordedOnTicket({ comments: [opened, reviewPassed(1), record], prNumber: 362 }), true);
    assert.equal(mergeRecordedOnTicket({ comments: [opened, reviewPassed(1), record, reviewPassed(20)], prNumber: 362 }), true);
    assert.equal(mergeRecordedOnTicket({ comments: [opened, reviewPassed(1)], prNumber: 362 }), false);
    assert.equal(mergeRecordedOnTicket({ comments: [record], prNumber: 36 }), false, 'a record for another PR is not this one');
    assert.equal(mergeRecordedOnTicket({}), false);
  });

  test('every merge record this package writes is recognised', () => {
    for (const text of [
      `Merged: PR #7 (https://github.com/o/r/pull/7) squash-merged into main at x.`,
      `Merged: PR #7 (https://github.com/o/r/pull/7) was already merged into main at x when this step came to merge it`,
      `Merged by Lane A: PR #7 (https://github.com/o/r/pull/7) squash-merged into main at x.`,
      `PR #7 (https://github.com/o/r/pull/7) is already merged (at x), so Lane B has nothing left to merge.`,
      `Merged elsewhere: PR #7 (https://github.com/o/r/pull/7), this ticket's own pull request, was merged`,
      `CLOSED, WORK ALREADY LIVE: PR #7 (https://github.com/o/r/pull/7), this ticket's own pull request, was merged`,
    ]) assert.ok(isMergeRecordFor(text, 7), text);
    assert.ok(!isMergeRecordFor('Merged: PR #70 (https://github.com/o/r/pull/70) squash-merged', 7), 'PR #70 is not PR #7');
    assert.ok(!isMergeRecordFor('PR opened: https://github.com/o/r/pull/7', 7));
  });

  test('the relay asks it only when there is no word of his to act on, and dry-run writes nothing', () => {
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'scripts', 'clickup.mjs'), 'utf8');
    const ignoreArm = src.slice(src.indexOf("if (decision.act === 'ignore') {"), src.indexOf("say(task, 'nothing', decision.reason);"));
    assert.match(ignoreArm, /await finishUnaskedMerge\(task, comments\)/, 'the ignore arm tries the merged-elsewhere finish first');
    const at = src.indexOf('const finishUnaskedMerge = async');
    assert.ok(at > 0);
    const block = src.slice(at, src.indexOf('const relayReadyToLaunch = async'));
    assert.ok(block.includes('unaskedMergePlan({'));
    const dry = block.indexOf('if (dryRun)');
    const move = block.indexOf('moveMergedTicket(');
    assert.ok(dry > 0 && dry < move, 'dry run returns before the first write');
    const bail = block.indexOf('if (!moved)');
    assert.ok(bail > move, 'the move is checked straight after it');
    for (const step of ['postNote(', 'announce(', 'afterMainMoved(']) {
      assert.ok(block.indexOf(step) > bail, `${step} only after the move read back`);
    }
    assert.match(block, /isReadyToLaunch\(before\)/, 'a ticket he moved meanwhile is left where he put it');
    assert.match(block, /nextPassRetries: true/);
  });
});
