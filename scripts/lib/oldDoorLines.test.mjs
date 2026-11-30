import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oldDoorLines } from './oldDoorLines.mjs';

const COMMANDS = ['get', 'claim', 'task', 'task-name', 'pass-reconcile'];

test('a command the new door has, named through the old door, is found with its line', () => {
  const text = 'one\nrun `npm run clickup -- claim --task WC-1` now\nthree';
  assert.deepEqual(oldDoorLines(text, COMMANDS), [
    { line: 2, command: 'claim', text: 'run `npm run clickup -- claim --task WC-1` now' },
  ]);
});

test('a command the new door does not have (whoami) may still name the old door', () => {
  assert.deepEqual(oldDoorLines('npm run clickup -- whoami', COMMANDS), []);
});

test('the new door, and the bare old name, are not findings', () => {
  assert.deepEqual(oldDoorLines('npm run wavecenter -- get --task WC-1\n`npm run clickup` bare', COMMANDS), []);
});

test('a hyphenated command is read whole, so task-name is not mistaken for task', () => {
  assert.deepEqual(oldDoorLines('npm run clickup -- task-name --task WC-1', ['task']), []);
  assert.equal(oldDoorLines('npm run clickup -- task-name --task WC-1', COMMANDS)[0].command, 'task-name');
});

test('a command wrapped onto the next line is still found, on the line the old door starts', () => {
  const found = oldDoorLines('close it (`npm run clickup --\n   pass-reconcile`)', COMMANDS);
  assert.deepEqual(found.map((f) => [f.line, f.command]), [[1, 'pass-reconcile']]);
});
