/**
 * `settings`, `pause-check`, `wip-check` and `pass-timeout` on WaveCenter's
 * own door (WC-286), against a fake tracker: a local HTTP server answering
 * the Settings page, the project's ticket list, one ticket and its comments
 * the way the real tracker does, recording every request it was sent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDoorCommand } from './commands.mjs';
import { hideSecrets, limitWords, linkedTicket, readSnapshot, ticketOfPr, wipVerdict } from './lanes.mjs';
import { writeMarker } from './claim.mjs';

const TOKEN = 'fake-token-never-printed-286';

const CONTROLS = [
  { key: 'wake.loop-build', value: '300', isDefault: false },
  { key: 'paused', value: 'off', isDefault: true },
  { key: 'paused.loop-build', value: 'off', isDefault: true },
  { key: 'paused.relay', value: 'off', isDefault: true },
  { key: 'wip-cap', value: '2', isDefault: false },
  { key: 'model.loop-build', value: 'default', isDefault: true },
];

async function fakeTracker({ controls = CONTROLS, changes = [], tickets = [], settingsStatus = 200, refuseComment = false } = {}) {
  const requests = [];
  const byId = new Map(tickets.map((t) => [t.id, { comments: [], ...t }]));
  let nextComment = 100;
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    requests.push({ method: req.method, url: req.url, body: raw });
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized' });
    if (req.method === 'GET' && req.url === '/pipeline-controls/wavecenter') {
      if (settingsStatus !== 200) return send(settingsStatus, { error: 'boom', message: 'the database is down.' });
      return send(200, { controls, changes });
    }
    if (req.method === 'GET' && req.url === '/projects/wavecenter/tickets') return send(200, { tickets: [...byId.values()].map(({ comments, ...t }) => t) });
    const m = /^\/tickets\/([A-Z0-9-]+)(\/comments)?$/.exec(req.url);
    const t = m && byId.get(m[1]);
    if (!t) return send(404, { error: 'not-found' });
    if (req.method === 'GET' && !m[2]) return send(200, t);
    if (req.method === 'POST' && m[2]) {
      if (refuseComment) return send(500, { error: 'boom', message: 'comments are off.' });
      const c = { id: nextComment++, body: JSON.parse(raw).body };
      t.comments.push(c);
      return send(201, c);
    }
    return send(405, { error: 'method' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, byId, close: () => new Promise((r) => server.close(r)) };
}

async function run(argv, fake, { env: extraEnv = {}, ...extra } = {}) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN, ...extraEnv },
    out: (l) => out.push(l), err: (l) => err.push(l),
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter', operatorName: 'Dane', githubRepo: 'o/r' },
    ...extra,
  });
  const all = [...out, ...err].join('\n');
  assert.ok(!all.includes(TOKEN), 'the token is never printed');
  return { code, out, err };
}

// ── settings ─────────────────────────────────────────────────────────────────

test('settings prints one name=value line per control, and only reads', async () => {
  const fake = await fakeTracker();
  const r = await run(['settings'], fake);
  await fake.close();
  assert.equal(r.code, 0);
  assert.deepEqual(r.out, CONTROLS.map((c) => `${c.key}=${c.value}`));
  assert.match(r.err[0], /6 pipeline control\(s\) for wavecenter, 2 changed from the default/);
  assert.ok(fake.requests.every((q) => q.method === 'GET'));
});

test('settings prints nothing, exit 1, when the tracker fails or a control has no value', async () => {
  let fake = await fakeTracker({ settingsStatus: 500 });
  let r = await run(['settings'], fake);
  await fake.close();
  assert.equal(r.code, 1);
  assert.deepEqual(r.out, []);
  assert.match(r.err.at(-1), /could not read the pipeline controls.*HTTP 500/);

  fake = await fakeTracker({ controls: [{ key: 'paused', value: null }] });
  r = await run(['settings'], fake);
  await fake.close();
  assert.equal(r.code, 1);
  assert.deepEqual(r.out, []);

  r = await run(['settings'], null);
  assert.equal(r.code, 1, 'an unreachable tracker is exit 1');
});

// ── pause-check ──────────────────────────────────────────────────────────────

test('pause-check: running is exit 0 with one line', async () => {
  const fake = await fakeTracker();
  const r = await run(['pause-check', '--lane', 'loop-build'], fake);
  await fake.close();
  assert.equal(r.code, 0);
  assert.deepEqual(r.out, ['running — neither the whole pipeline nor loop-build is paused']);
});

test('pause-check: a paused lane or pipeline is exit 3, naming who paused it and when, in Mountain time', async () => {
  const controls = CONTROLS.map((c) => (c.key === 'paused.loop-build' ? { ...c, value: 'on' } : c));
  const changes = [{ setting: 'paused.loop-build', to: 'on', actorName: 'Dane', at: '2026-11-13T14:30:00.000Z' }];
  let fake = await fakeTracker({ controls, changes });
  let r = await run(['pause-check', '--lane', 'loop-build'], fake);
  await fake.close();
  assert.equal(r.code, 3);
  assert.equal(r.out[0], 'paused by Dane at Nov 13, 2026, 7:30 AM MST — not starting /loop-build (loop-build is paused on the Settings page; a pass already running finishes)');

  fake = await fakeTracker({ controls: CONTROLS.map((c) => (c.key === 'paused' ? { ...c, value: 'on' } : c)) });
  r = await run(['pause-check', '--lane', 'relay'], fake);
  await fake.close();
  assert.equal(r.code, 3);
  assert.match(r.out[0], /^paused by someone the change log no longer names at a time the change log no longer shows — not starting the relay pass \(the whole pipeline is paused/);
});

test('pause-check fails safe: an unreadable tracker, or a lane with no switch, is paused', async () => {
  let fake = await fakeTracker({ settingsStatus: 503 });
  let r = await run(['pause-check', '--lane', 'loop-build'], fake);
  await fake.close();
  assert.equal(r.code, 3);
  assert.match(r.out[0], /^could not read the pipeline settings, so \/loop-build is treated as PAUSED/);

  fake = await fakeTracker();
  r = await run(['pause-check', '--lane', 'loop-review'], fake);
  await fake.close();
  assert.equal(r.code, 3);
  assert.match(r.out[0], /has no "paused\.loop-review" setting/);

  r = await run(['pause-check', '--lane', 'loop-build'], null, { env: { TRACKER_TOKEN_LOOP_BUILD: '' } });
  assert.equal(r.code, 3, 'no sign-in pauses too');
});

test('pause-check refuses a missing or odd --lane with exit 2, asking nothing', async () => {
  for (const argv of [['pause-check'], ['pause-check', '--lane'], ['pause-check', '--lane', 'Loop Build']]) {
    const r = await run(argv, null);
    assert.equal(r.code, 2);
    assert.match(r.err[0], /^pause-check: refused — --lane names the lane asking/);
  }
});

// ── wip-check ────────────────────────────────────────────────────────────────

const NOW = Date.parse('2026-11-29T20:00:00.000Z');
const minutesAgo = (m) => new Date(NOW - m * 60_000).toISOString();
const ticket = (n, status, updatedMinutesAgo = 5) => ({ id: `WC-${n}`, status, updatedAt: minutesAgo(updatedMinutesAgo) });
const pr = (number, n) => ({ number, state: 'OPEN', body: `Summary\n\nTicket: http://mac-mini.local:4180/t/WC-${n}\n` });

test('wip-check counts building and in-review tickets with a PR, and fresh builds, against the Settings cap', async () => {
  const fake = await fakeTracker({ tickets: [ticket(1, 'building'), ticket(2, 'in review'), ticket(3, 'ready to launch'), ticket(4, 'rework'), ticket(5, 'live')] });
  const prs = [pr(11, 2), pr(13, 3), pr(14, 4), pr(15, 5), { number: 16, state: 'OPEN', body: 'Ticket: https://app.clickup.com/t/86bd1frf2' }];
  const r = await run(['wip-check'], fake, { openPrs: () => ({ ok: true, prs }), nowMs: NOW });
  await fake.close();
  assert.equal(r.code, 3, 'two in flight with a cap of two is full');
  assert.deepEqual(r.out, ['full: 2 of 2 in flight (WC-2, WC-1)']);
  assert.match(r.err[0], /^wip-check: cap 2 from the Settings page; in flight: WC-2, WC-1 \(1 building with no pull request yet\)\. Open pull requests: 5, of which 1 count/);
  assert.match(r.err[0], /1 waiting on Dane, 0 whose build pass died, 1 in rework, 0 queued, 1 already live, 1 with no ticket found/);
});

test('wip-check: room is exit 0; a build pass that died with a PR open holds no slot', async () => {
  const fake = await fakeTracker({ tickets: [ticket(1, 'building', 200), ticket(2, 'queued')] });
  const r = await run(['wip-check'], fake, { openPrs: () => ({ ok: true, prs: [pr(11, 1)] }), nowMs: NOW });
  await fake.close();
  assert.equal(r.code, 0);
  assert.deepEqual(r.out, ['room: 0 of 2 in flight']);
  assert.match(r.err[0], /1 whose build pass died/);
});

test('wip-check: a hand run may try another cap; a lane pass never may', async () => {
  const tickets = [ticket(1, 'building'), ticket(2, 'building')];
  let fake = await fakeTracker({ tickets });
  let r = await run(['wip-check'], fake, { openPrs: () => ({ ok: true, prs: [] }), nowMs: NOW, env: { CLAUDE_LOOP_WIP_CAP: '9' } });
  await fake.close();
  assert.deepEqual([r.code, r.out[0]], [0, 'room: 2 of 9 in flight']);
  assert.match(r.err[0], /cap 9 from CLAUDE_LOOP_WIP_CAP for this hand run \(the Settings page says 2\)/);

  fake = await fakeTracker({ tickets });
  r = await run(['wip-check'], fake, { openPrs: () => ({ ok: true, prs: [] }), nowMs: NOW, env: { CLAUDE_LOOP_WIP_CAP: '9', LOOP_RUNNER_PID: '123' } });
  await fake.close();
  assert.deepEqual([r.code, r.out[0]], [3, 'full: 2 of 2 in flight (WC-1, WC-2)']);
});

test('wip-check fails open: anything it cannot read is exit 1, "could not tell"', async () => {
  const cases = [
    [{ settingsStatus: 500 }, () => ({ ok: true, prs: [] }), /the Settings page's cap could not be read/],
    [{ controls: CONTROLS.filter((c) => c.key !== 'wip-cap') }, () => ({ ok: true, prs: [] }), /has no the "wip-cap" setting/],
    [{}, () => ({ ok: false, problem: 'gh is not signed in' }), /GitHub's open pull requests for o\/r could not be listed: gh is not signed in/],
  ];
  for (const [opts, openPrs, why] of cases) {
    const fake = await fakeTracker(opts);
    const r = await run(['wip-check'], fake, { openPrs, nowMs: NOW });
    await fake.close();
    assert.equal(r.code, 1);
    assert.match(r.out[0], /^could not tell how many tickets are in flight \(/);
    assert.match(r.out[0], why);
    assert.match(r.out[0], /the work-in-progress cap was NOT applied: the pass goes on without it\.$/);
  }
});

test('ticketOfPr never reads WC-12 as WC-123, and the earliest named ticket wins', () => {
  assert.equal(ticketOfPr('Ticket: http://x:4180/t/WC-123', ['WC-12', 'WC-123']), 'WC-123');
  assert.equal(ticketOfPr('Ticket: http://x:4180/t/WC-12\nafter WC-9', ['WC-9', 'WC-12']), 'WC-12');
  assert.equal(ticketOfPr('no ticket here', ['WC-1']), null);
  assert.equal(wipVerdict({ tickets: [], prs: [], cap: 1 }).line, 'room: 0 of 1 in flight');
});

test('ticketOfPr reads the ticket link first, even when another ticket is named above it', () => {
  const at = { pageUrl: 'http://mac-mini.local:4180', prefix: 'WC' };
  const body = 'Follows WC-12 (merged).\n\nTicket: http://mac-mini.local:4180/t/WC-20';
  assert.equal(ticketOfPr(body, ['WC-12', 'WC-20'], at), 'WC-20');
  assert.equal(ticketOfPr('Follows WC-12.\nTicket: http://127.0.0.1:4180/tickets/WC-20', ['WC-12', 'WC-20'], at), 'WC-20', 'any host, the API link too');
  assert.equal(ticketOfPr('Follows WC-12.\nhttp://mac-mini.local:9999/t/WC-20', ['WC-12', 'WC-20'], at), 'WC-12', 'another port is not the tracker: fall back');
  assert.equal(linkedTicket('Ticket: http://mac-mini.local:4180/t/WC-123', at), 'WC-123');
  assert.equal(linkedTicket('Ticket: https://app.clickup.com/t/86bd1frf2', at), '86BD1FRF2');
  assert.equal(linkedTicket('no link, just WC-4', at), null);
  // the cap counts the linked ticket: WC-20 in review is in flight, WC-12 is Live
  const tickets = [{ id: 'WC-12', status: 'live' }, { id: 'WC-20', status: 'in review' }];
  const v = wipVerdict({ tickets, prs: [{ number: 7, state: 'OPEN', body }], cap: 1, ...at });
  assert.equal(v.line, 'full: 1 of 1 in flight (WC-20)');
  // a link to a ticket the tracker does not list is "no ticket found", never a guess
  const u = wipVerdict({ tickets, prs: [{ number: 8, state: 'OPEN', body: 'Ticket: http://mac-mini.local:4180/t/WC-99 after WC-20' }], cap: 1, ...at });
  assert.equal(u.line, 'room: 0 of 1 in flight');
  assert.match(u.detail, /1 with no ticket found/);
});

test('pause-check and wip-check keep their one line when the config names no project', async () => {
  const config = { apiUrl: 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: null, operatorName: 'Dane', githubRepo: 'o/r' };
  const paused = await run(['pause-check', '--lane', 'loop-build'], null, { config });
  assert.equal(paused.code, 3);
  assert.equal(paused.out.length, 1);
  assert.match(paused.out[0], /treated as PAUSED.*names no projectSlug/);
  const wip = await run(['wip-check'], null, { config });
  assert.equal(wip.code, 1);
  assert.equal(wip.out.length, 1);
  assert.match(wip.out[0], /^could not tell how many tickets are in flight \(spirality\.project\.json names no projectSlug/);
  const settings = await run(['settings'], null, { config });
  assert.equal(settings.code, 1);
  assert.deepEqual(settings.out, []);
});

// ── pass-timeout ─────────────────────────────────────────────────────────────

const markerIn = (task, skill = 'loop-build') => {
  const file = join(mkdtempSync(join(tmpdir(), 'wc-timeout-')), 'loop-pass-claim.json');
  if (task) writeMarker(file, { task, skill, at: '2026-11-29T18:00:00.000Z', pid: 1 });
  return file;
};

const SNAPSHOT = [
  '1\t200\t02:00:01\tclaude -p /loop-build',
  '2\t201\t01:10:00\tnpm run verify',
  '3\t202\t01:09:59\tnode next build --token=sk-live-abcdefghijklmnop1234567890',
  '3\t203\t00:00:05\tcurl -H Authorization: Bearer abc.def.ghi https://example.test',
].join('\n');

test('pass-timeout writes a plain note on the Building ticket the build pass held, read back', async () => {
  const fake = await fakeTracker({ tickets: [ticket(7, 'building')] });
  const r = await run(['pass-timeout', '--pass', 'loop-build', '--limit', '7200', '--snapshot', '/snap'], fake, { markerFile: markerIn('WC-7'), readFile: () => SNAPSHOT });
  await fake.close();
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.match(r.out[0], /^pass-timeout: WC-7 told its \/loop-build pass ran out of time \(Comment \d+ added/);
  const note = fake.byId.get('WC-7').comments[0].body;
  assert.match(note, /This \/loop-build pass ran out of time: it was still running at its 2 hours limit/);
  assert.match(note, /- 01:09:59: `node next build --token=\[hidden\]`/);
  assert.ok(!note.includes('abc.def.ghi'), 'a bearer token is hidden');
  assert.ok(!note.includes('sk-live'), 'no secret rides in the note');
  assert.match(note, /WC-7 is still in Building\. The next build pass hands it back/);
  assert.equal(fake.byId.get('WC-7').status, 'building', 'it never moves the ticket');
});

test('pass-timeout writes nothing when no ticket was held, it was handed on, or the marker is another lane\'s', async () => {
  const fake = await fakeTracker({ tickets: [ticket(7, 'in review')] });
  let r = await run(['pass-timeout', '--pass', 'loop-review', '--limit', '3600'], fake, { markerFile: markerIn(null) });
  assert.equal(r.code, 0);
  assert.match(r.out[0], /no ticket was recorded as held by it, so no ticket was written to/);
  r = await run(['pass-timeout', '--pass', 'loop-build'], fake, { markerFile: markerIn('WC-7') });
  assert.equal(r.code, 0);
  assert.match(r.out[0], /WC-7 is in "in review", not Building, so it was handed on and nothing was written/);
  r = await run(['pass-timeout', '--pass', 'loop-intake'], fake, { markerFile: markerIn('WC-7') });
  assert.equal(r.code, 0);
  assert.match(r.out[0], /the claim marker is \/loop-build's \(WC-7\), not this pass's/);
  await fake.close();
  assert.ok(fake.requests.every((q) => q.method === 'GET'), 'nothing was written');
});

test('pass-timeout: a note that does not save is exit 1, saying so', async () => {
  const fake = await fakeTracker({ tickets: [ticket(7, 'building')], refuseComment: true });
  const r = await run(['pass-timeout', '--pass', 'loop-build', '--snapshot', '/gone'], fake, { markerFile: markerIn('WC-7'), readFile: () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } });
  await fake.close();
  assert.equal(r.code, 1);
  assert.match(r.err.at(-1), /^pass-timeout: NOT saved: the note on WC-7/);
});

test('pass-timeout needs --pass', async () => {
  const r = await run(['pass-timeout'], null, { markerFile: markerIn(null) });
  assert.equal(r.code, 2);
});

test('the snapshot is read deepest first, cut short, with secrets hidden', () => {
  const rows = readSnapshot(`${SNAPSHOT}\nnot a row\n`);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((x) => x.depth), [3, 3, 2, 1]);
  assert.equal(readSnapshot(`1\t1\t00:01\t${'x '.repeat(200)}`)[0].command.length, 161);
  assert.equal(hideSecrets('cat /Users/someone/WebApps/wavecenter/scripts/door/lanes.mjs'), 'cat /Users/someone/WebApps/wavecenter/scripts/door/lanes.mjs');
  assert.equal(hideSecrets('PASSWORD="a b c" run'), 'PASSWORD=[hidden] run');
  assert.equal(hideSecrets('mysql -u root --password hunter2'), 'mysql -u root --password [hidden]');
  assert.equal(hideSecrets('curl --token abc123short x'), 'curl --token [hidden] x');
  assert.equal(hideSecrets('node tool.js --api-key "a b" --secret \'s\' y'), 'node tool.js --api-key [hidden] --secret [hidden] y');
  assert.equal(hideSecrets('git clone https://dane:ghp_short12@github.com/x'), 'git clone https://[hidden]@github.com/x');
  assert.equal(hideSecrets('psql postgres://u:pw@db:5432/x'), 'psql postgres://[hidden]@db:5432/x');
  assert.equal(hideSecrets('git -C /a/b fetch https://github.com/o/r'), 'git -C /a/b fetch https://github.com/o/r');
  assert.equal(hideSecrets('npm run --silent wavecenter -- wip-check'), 'npm run --silent wavecenter -- wip-check');
  assert.equal(limitWords(7200), '2 hours');
  assert.equal(limitWords(90 * 60), '90 minutes');
  assert.equal(limitWords(undefined), 'its time limit');
});
