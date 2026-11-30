/**
 * WaveCenter's own door answers the lane runners' `pause-check` and
 * `wip-check` (scripts/door/lanes.mjs, WC-286) with the same lines and exit
 * codes as today's door (`npm run clickup -- <command>`), so the switch
 * changes nothing a runner reads. This test hands the same Settings page,
 * tickets and pull requests to both sides' rules and checks they agree.
 *
 * It lives here, not in scripts/door/, because the door's files never name
 * the old copy (the guard in scripts/door/tracker.test.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { capInForce, pauseVerdict, wipVerdict } from '../door/lanes.mjs';

const require = createRequire(import.meta.url);
const pipelinePause = require('../../loop/lib/pipelinePause.js');
const wipCheck = require('../../loop/lib/wipCheck.js');

const controls = (over = {}) => [
  ['paused', 'off'], ['paused.loop-build', 'off'], ['paused.loop-review', 'off'], ['paused.relay', 'off'], ['wip-cap', '3'],
].map(([key, value]) => ({ key, value: over[key] ?? value }));

test('pause-check: both doors give the same line and exit for every case', () => {
  const changes = [{ setting: 'paused.loop-build', to: 'on', actorName: 'Dane', at: '2026-11-13T14:30:00.000Z' }];
  const cases = [
    [{ ok: true, controls: controls(), changes: [] }, 'loop-build'],
    [{ ok: true, controls: controls({ 'paused.loop-build': 'on' }), changes }, 'loop-build'],
    [{ ok: true, controls: controls({ paused: 'on' }), changes: [] }, 'relay'],
    [{ ok: true, controls: controls(), changes: [] }, 'loop-intake'],
    [{ ok: true, controls: controls().filter((c) => c.key !== 'paused'), changes: [] }, 'loop-review'],
    [{ ok: false, why: 'the tracker answered HTTP 503' }, 'loop-build'],
  ];
  for (const [read, lane] of cases) {
    const now = pauseVerdict(read, lane);
    const old = pipelinePause.settingsPauseVerdict(read, lane);
    assert.deepEqual([now.code, now.line], [old.code, old.line], `${lane}: ${JSON.stringify(read).slice(0, 80)}`);
  }
});

test('wip-check: both doors read the same cap, and the same "could not tell"', () => {
  const reads = [
    [{ ok: true, controls: controls() }, {}],
    [{ ok: true, controls: controls() }, { CLAUDE_LOOP_WIP_CAP: '8' }],
    [{ ok: true, controls: controls() }, { CLAUDE_LOOP_WIP_CAP: '8', LOOP_RUNNER_PID: '42' }],
    [{ ok: true, controls: controls({ 'wip-cap': 'lots' }) }, {}],
    [{ ok: false, why: 'HTTP 500' }, {}],
  ];
  for (const [settings, env] of reads) {
    const now = capInForce(settings, env);
    const old = wipCheck.capInForce({ settings, env });
    assert.deepEqual({ cap: now.cap, source: now.source ?? null, why: now.why }, { cap: old.cap, source: old.source ?? null, why: old.why });
  }
});

test('wip-check: both doors print the same line and exit on the same tickets and pull requests', () => {
  const NOW = Date.parse('2026-11-29T20:00:00.000Z');
  const ago = (m) => NOW - m * 60_000;
  // [id, status, minutes since it last changed]
  const rows = [
    ['WC-1', 'building', 5], ['WC-2', 'in review', 30], ['WC-3', 'ready to launch', 60], ['WC-4', 'rework', 60],
    ['WC-5', 'live', 600], ['WC-6', 'building', 300], ['WC-7', 'building', 1], ['WC-8', 'queued', 1], ['WC-12', 'in review', 2],
  ];
  const pr = (number, body) => ({ number, state: 'OPEN', body });
  const link = (id) => `Summary\n\nTicket: http://mac-mini.local:4180/t/${id}\n`;
  const prs = [
    pr(1, link('WC-2')), pr(2, link('WC-3')), pr(3, link('WC-4')), pr(4, link('WC-5')), pr(5, link('WC-6')),
    pr(6, link('WC-12')), pr(7, link('WC-2')), pr(8, 'Ticket: https://app.clickup.com/t/86bd1frf2'), pr(9, link('WC-123')),
    // another ticket named above the link: both doors read the link (WC-1), not the earlier WC-5
    pr(10, `Follows WC-5 (merged).\n\n${link('WC-1')}`),
    // the API link, on another host: still the tracker's
    pr(11, 'Follows WC-5.\nTicket: http://127.0.0.1:4180/tickets/WC-7'),
    // no link at all: both fall back to the earliest id named
    pr(12, 'Picks up where WC-8 left off; see WC-1.'),
  ];
  const newShape = rows.map(([id, status, m]) => ({ id, status, updatedAt: new Date(ago(m)).toISOString() }));
  const oldShape = rows.map(([id, status, m]) => ({ id, status: { status }, date_updated: ago(m) }));
  for (const cap of [1, 4, 5, 9]) {
    const now = wipVerdict({ tickets: newShape, prs, cap, nowMs: NOW, pageUrl: 'http://mac-mini.local:4180', prefix: 'WC' });
    const old = wipCheck.wipCheckVerdict({ tickets: oldShape, prs, cap, nowMs: NOW });
    assert.deepEqual([now.code, now.line, now.detail], [old.code, old.line, old.detail], `cap ${cap}`);
  }
});
