import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OLD_DOOR, oldDoorLines } from './oldDoorLines.mjs';

test('the old command is the old npm script', () => {
  assert.equal(OLD_DOOR, 'npm run ' + 'clickup');
});

test('an old-door command is found with its line', () => {
  const text = `one\nrun \`${OLD_DOOR} -- claim --task WC-1\` now\nthree`;
  assert.deepEqual(oldDoorLines(text), [
    { line: 2, command: 'claim', text: `run \`${OLD_DOOR} -- claim --task WC-1\` now` },
  ]);
});

test('since WC-289 every old-door command is a finding, one the new door never had included', () => {
  assert.equal(oldDoorLines(`${OLD_DOOR} -- whoami`)[0].command, 'whoami');
});

test('the bare old name is a finding too; the new door is not', () => {
  assert.deepEqual(oldDoorLines(`npm run wavecenter -- get --task WC-1\n\`${OLD_DOOR}\` bare`).map((f) => [f.line, f.command]), [[2, '']]);
});

test('a hyphenated command is read whole, so task-name is not mistaken for task', () => {
  assert.equal(oldDoorLines(`${OLD_DOOR} -- task-name --task WC-1`)[0].command, 'task-name');
});

test('a command wrapped onto the next line is still found, on the line the old door starts', () => {
  const found = oldDoorLines(`close it (\`${OLD_DOOR} --\n   pass-reconcile\`)`);
  assert.deepEqual(found.map((f) => [f.line, f.command]), [[1, 'pass-reconcile']]);
});
