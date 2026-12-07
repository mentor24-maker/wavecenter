import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pointsRatioLine } from './pointsRatio.ts';

test('adds up every member and divides task points by automatic points', () => {
  assert.equal(
    pointsRatioLine([{ globular: 30000, granular: 3000 }, { globular: 1500, granular: 200 }]),
    'Task points ÷ automatic points: 9.8 to 1 (31,500 ÷ 3,200, all members together).',
  );
});

test('says why when there are no automatic points', () => {
  assert.match(pointsRatioLine([]), /no automatic points yet/);
  assert.match(pointsRatioLine([{ globular: 200, granular: 0 }]), /no automatic points yet/);
});

test('says why when no finished task has points', () => {
  assert.match(pointsRatioLine([{ globular: 0, granular: 12 }]), /no finished task has any points yet/);
});
