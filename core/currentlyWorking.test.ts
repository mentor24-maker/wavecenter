import test from 'node:test';
import assert from 'node:assert/strict';
import { currentlyWorkingAccess, workingTaskFromRow } from './currentlyWorking.ts';

test('a working task row is read into its id and title (WC-307)', () => {
  assert.deepEqual(workingTaskFromRow({ id: 't1', title: 'Build the module', status: 'doing' }), { id: 't1', title: 'Build the module' });
  assert.deepEqual(workingTaskFromRow({ id: 't2', title: null }), { id: 't2', title: '' });
});

test('a working task row with no id cannot be linked to, so it is left out', () => {
  for (const row of [null, undefined, 'x', 3, {}, { id: '' }, { id: 7, title: 'x' }]) assert.equal(workingTaskFromRow(row), null, String(row));
});

test('currently working module: a failed sign-in check is never told to sign in', () => {
  assert.equal(currentlyWorkingAccess({ signedIn: false, checkFailed: true }, true), 'check-failed');
});

test('currently working module: a signed-out visitor reads nothing', () => {
  assert.equal(currentlyWorkingAccess({ signedIn: false, checkFailed: false }, true), 'signed-out');
});

test('currently working module: a signed-in member reads the tasks', () => {
  assert.equal(currentlyWorkingAccess({ signedIn: true, checkFailed: false }, true), 'read');
});

test('currently working module: no database settings says so', () => {
  assert.equal(currentlyWorkingAccess({ signedIn: false, checkFailed: false }, false), 'no-database');
  assert.equal(currentlyWorkingAccess({ signedIn: true, checkFailed: false }, false), 'no-database');
});
