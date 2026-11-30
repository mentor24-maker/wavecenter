/**
 * WaveCenter's own door (scripts/door/claim.mjs, WC-285) and today's door
 * (`npm run clickup -- claim` / `pass-reconcile`) share one claim marker on
 * purpose, so a switch from one to the other mid-day strands nothing. This
 * test hands each door's marker to the other's reader, and checks the two
 * agree on what they print and decide.
 *
 * It lives here, not in scripts/door/, because the door's files never name
 * the old copy (the guard in scripts/door/tracker.test.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MARKER_FILE, handbackDestination, markerBlocksClaim, markerFileIn, readMarker, reconcileDecision, reconcileExitCode, reconcileMessage, writeMarker } from '../door/claim.mjs';

const require = createRequire(import.meta.url);
const passClaim = require('../../loop/lib/passClaim.js');
const passHandback = require('../../loop/lib/passHandback.js');

const gitDir = () => mkdtempSync(join(tmpdir(), 'wc-claim-compat-'));

test('both doors keep the marker in the same file beside the shared git folder', () => {
  const dir = gitDir();
  assert.equal(MARKER_FILE, passClaim.MARKER_FILE);
  assert.equal(markerFileIn(dir), passClaim.markerPath(dir));
});

test('a marker the new door writes is read by today\'s door', () => {
  const file = markerFileIn(gitDir());
  assert.equal(writeMarker(file, { task: 'WC-285', at: '2026-11-30T00:27:19.445Z', pid: 26347 }), null);
  const old = passClaim.readMarker(file);
  assert.equal(old.found, true);
  assert.deepEqual(old.record, { task: 'WC-285', skill: 'loop-build', at: '2026-11-30T00:27:19.445Z', pid: 26347 });
  // and today's decision on it is the one a pass would act on
  assert.equal(passClaim.reconcileDecision({ marker: old, status: 'building' }).action, 'handback');
  assert.equal(passHandback.markerBlocksClaim({ marker: old, task: 'WC-286', status: 'building' }) !== null, true);
});

test('a marker today\'s door writes is read by the new door', () => {
  const file = markerFileIn(gitDir());
  // Exactly as today's claim writes it (loop-build's writePassMarker).
  writeFileSync(file, `${JSON.stringify(passClaim.newClaimRecord({ task: 'WC-285', skill: 'loop-build', pid: 26347 }), null, 2)}\n`);
  const fresh = readMarker(file);
  assert.equal(fresh.found, true);
  assert.equal(fresh.record.task, 'WC-285');
  assert.equal(fresh.record.skill, 'loop-build');
  assert.equal(fresh.record.pid, 26347);
  assert.ok(Number.isFinite(Date.parse(fresh.record.at)));
  assert.deepEqual(fresh.record, passClaim.readMarker(file).record);
});

test('the two doors print the same reconcile line and exit code for every outcome', () => {
  const file = markerFileIn(gitDir());
  writeFileSync(file, `${JSON.stringify({ task: 'WC-12', skill: 'loop-build', at: '2026-11-29T20:05:00.000Z', pid: 1 })}\n`);
  const marker = readMarker(file);
  const oldMarker = passClaim.readMarker(file);
  const ours = { state: 'ours', why: 'this pass runs under the build runner (pid 4)' };
  for (const status of ['building', 'in review', '']) {
    const fresh = reconcileDecision({ marker, lock: ours, status });
    const old = passHandback.seatGate(ours, oldMarker) || passClaim.reconcileDecision({ marker: oldMarker, status, trigger: passClaim.TRIGGER_PASS });
    assert.equal(fresh.action, old.action, status);
    assert.equal(reconcileMessage(fresh, 'Queued'), passClaim.reconcileMessage(old, { destination: 'Queued' }), status);
    assert.equal(reconcileExitCode(fresh.action), passClaim.reconcileExitCode({ action: old.action }), status);
  }
  const held = { state: 'held', why: 'a build runner (pid 4) is running and this session is not under it' };
  const fresh = reconcileDecision({ marker, lock: held, status: 'building' });
  const old = passHandback.seatGate(held, oldMarker);
  assert.equal(reconcileMessage(fresh), passClaim.reconcileMessage(old));
  const none = { found: false, record: null, why: '' };
  assert.equal(reconcileMessage(reconcileDecision({ marker: none, lock: ours })), passClaim.reconcileMessage(passClaim.reconcileDecision({ marker: none })));
  assert.equal(reconcileExitCode('handback', false), passClaim.reconcileExitCode({ action: 'handback', ok: false }));
});

test('the two doors agree when a claim may write over a marker, and where a stranded ticket goes', () => {
  const marker = { found: true, record: { task: 'WC-11' }, why: '' };
  for (const [task, status] of [['WC-11', 'building'], ['WC-10', 'building'], ['WC-10', ''], ['WC-10', 'live']]) {
    assert.equal(markerBlocksClaim({ marker, task, markedStatus: status }), passHandback.markerBlocksClaim({ marker, task, status }), `${task} ${status}`);
  }
  const broken = { found: true, record: null, why: 'the marker is not valid JSON' };
  assert.equal(markerBlocksClaim({ marker: broken, task: 'WC-10' }), passHandback.markerBlocksClaim({ marker: broken, task: 'WC-10' }));
  for (const hasPr of [true, false, null]) {
    assert.equal(handbackDestination(hasPr).status, passHandback.handbackDestination(hasPr).status.toLowerCase());
  }
});
