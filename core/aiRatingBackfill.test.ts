import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_RATING_BACKFILL_TOOL, aiOnlyPoints, backfillPlan, backfillSummary } from './aiRatingBackfill.ts';
import type { Task } from './tasks.ts';

const DANE = 'dane';

function t(id: string, over: Partial<Pick<Task, 'title' | 'status' | 'ownerId' | 'points' | 'ownerPoints'>> = {}) {
  return { id, title: `Task ${id}`, status: 'done' as Task['status'], ownerId: DANE, points: 0, ownerPoints: null, ...over };
}

test('the backfill names its tool', () => {
  assert.equal(AI_RATING_BACKFILL_TOOL, 'ai-rating-backfill');
});

test('Dane’s "A": the AI score alone, averaged with other members’ votes; his own vote and score left out', () => {
  assert.equal(aiOnlyPoints(DANE, 36, []), 36);
  assert.equal(aiOnlyPoints(DANE, 17, [{ memberId: 'm1', points: 20 }]), 19, '(17 + 20) / 2, a half rounding up');
  assert.equal(aiOnlyPoints(DANE, 17, [{ memberId: DANE, points: 90 }, { memberId: 'm1', points: null }]), 17);
});

test('the plan changes every rated task of his, done ones included, and leaves unrated and others’ tasks alone', () => {
  const tasks = [
    t('done-zero'),
    t('done-owner-set', { points: 50, ownerPoints: 50 }),
    t('open', { status: 'todo', points: 22, ownerPoints: 30 }),
    t('unrated', { points: 5, ownerPoints: 5 }),
    t('someone-elses', { ownerId: 'm1', points: 3 }),
  ];
  const ai = new Map([['done-zero', 12], ['done-owner-set', 36], ['open', 13], ['someone-elses', 40]]);
  const votes = new Map([['open', [{ memberId: 'm1', points: 20 }]]]);
  const plan = backfillPlan(tasks, DANE, ai, votes);
  assert.deepEqual(
    plan.changes.map((c) => [c.taskId, c.before, c.after, c.ownerPointsBefore]),
    [['done-zero', 0, 12, null], ['done-owner-set', 50, 36, 50], ['open', 22, 17, 30]],
  );
  assert.equal(plan.unrated, 1);
  assert.equal(plan.alreadySet, 0);
  assert.equal(plan.totalBefore, 0 + 50 + 22 + 5);
  assert.equal(plan.totalAfter, 12 + 36 + 17 + 5);
  assert.equal(plan.finishedBefore, 0 + 50 + 5, 'finished tasks only, as Game > My Points counts them');
  assert.equal(plan.finishedAfter, 12 + 36 + 5);
});

test('a task with only an outdated rating, left out of the up-to-date scores, keeps its points and owner’s score', () => {
  // The script passes only up-to-date AI scores; a done task whose re-rating failed is not among them.
  const plan = backfillPlan([t('stale', { points: 40, ownerPoints: 40 }), t('fresh', { points: 0 })], DANE, new Map([['fresh', 12]]), new Map());
  assert.deepEqual(plan.changes.map((c) => c.taskId), ['fresh']);
  assert.equal(plan.unrated, 1);
  assert.equal(plan.finishedAfter, 40 + 12);
});

test('a second run changes nothing', () => {
  const ai = new Map([['a', 12], ['b', 36]]);
  const after = [t('a', { points: 12 }), t('b', { points: 36 })];
  const plan = backfillPlan(after, DANE, ai, new Map());
  assert.equal(plan.changes.length, 0);
  assert.equal(plan.alreadySet, 2);
  assert.equal(plan.totalBefore, plan.totalAfter);
});

test('a task already at the AI score but still holding his owner’s score is changed, so the score is cleared', () => {
  const plan = backfillPlan([t('a', { points: 12, ownerPoints: 12 })], DANE, new Map([['a', 12]]), new Map());
  assert.deepEqual(plan.changes.map((c) => c.taskId), ['a']);
});

test('the summary says what moved, names the owner, and leads with the finished-task total My Points shows', () => {
  assert.equal(
    backfillSummary({ rated: 10, changed: 8, owner: "Dane's", finishedBefore: 948, finishedAfter: 1500, totalBefore: 1000, totalAfter: 1600 }),
    "10 task(s) rated by the AI this run; changed the points of 8 task(s). Dane's finished-task total (what Game > My Points shows) 948 -> 1500 points; all tasks, open ones included, 1000 -> 1600 points.",
  );
  assert.match(
    backfillSummary({ rated: 0, changed: 3, owner: "member m1's", finishedBefore: 1, finishedAfter: 2, totalBefore: 1, totalAfter: 2 }, true),
    /would change.*member m1's finished-task total/,
  );
});
