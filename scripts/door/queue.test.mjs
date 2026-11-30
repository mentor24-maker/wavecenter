/**
 * `queue` and `waiting` on WaveCenter's own door (WC-280), against a fake
 * tracker: a local HTTP server answering the way the real tracker does (the
 * project's ticket list, open-only with `?open=true`, one ticket with its
 * comments, and seats), recording every request it was sent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { runDoorCommand } from './commands.mjs';
import { readWaitsOn, holdReasons } from './waitsOn.mjs';
import { buildOrder } from './statuses.mjs';
import { asInstruction, isLoopComment, waitingVerdict, WAITING, NOT_WAITING, CANNOT_TELL } from './waiting.mjs';

const TOKEN = 'fake-token-never-printed-280';
const MACHINE = "[machine] posted by a loop under Dane's token — not his word";
const DANE = 1;
const LOOP = 25;

async function fakeTracker({ tickets = [], unreadable = [], brokenList = false } = {}) {
  const requests = [];
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url });
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized' });
    if (req.method !== 'GET') return send(405, { error: 'method' });
    let m = /^\/projects\/wavecenter\/tickets(\?open=true)?$/.exec(req.url);
    if (m) {
      if (brokenList) return send(500, { error: 'boom', message: 'the database is down.' });
      const list = tickets.filter((t) => !m[1] || t.status !== 'live').map(({ comments, ...rest }) => rest);
      return send(200, { tickets: list });
    }
    m = /^\/actors\/(\d+)$/.exec(req.url);
    if (m) return send(200, { id: Number(m[1]), kind: 'human', name: Number(m[1]) === DANE ? 'Dane' : 'loop-build' });
    m = /^\/tickets\/([A-Z0-9-]+)$/.exec(req.url);
    if (m && unreadable.includes(m[1])) return send(500, { error: 'boom' });
    const t = m && byId.get(m[1]);
    if (!t) return send(404, { error: 'not-found', message: `no ticket ${m?.[1]}.` });
    return send(200, { comments: [], ...t });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((r) => server.close(r)) };
}

async function run(argv, fake, { prState } = {}) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), prState,
    config: {
      apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter',
      queueList: '0', operatorId: DANE, operatorName: 'Dane', mergeWords: ['merge', 'ship it'], loopTags: [], githubRepo: 'o/r',
    },
  });
  return { code, out, err };
}

const ticket = (n, status, extra = {}) => ({
  id: `WC-${n}`, project: 'wavecenter', name: `Ticket ${n}`, description: '', status, priority: 'normal',
  assignee: null, createdAt: `2026-11-${String(n).padStart(2, '0')}T12:00:00.000Z`, tags: [], ...extra,
});
const note = (id, body, createdAt, author = LOOP) => ({ id, parent: null, author, body, createdAt });

test('readWaitsOn reads ids and links, and keeps anything else as unparsed', () => {
  assert.deepEqual(readWaitsOn('Waits on: WC-279'), { ids: ['wc-279'], unparsed: [] });
  assert.deepEqual(readWaitsOn('- **Waits on:** WC-1, `WC-2`.\nwaits on: https://app.clickup.com/t/86abc'), { ids: ['wc-1', 'wc-2', '86abc'], unparsed: [] });
  assert.deepEqual(readWaitsOn('> Waits on: WC-1 and WC-2'), { ids: [], unparsed: ['WC-1 and WC-2'] });
  assert.deepEqual(readWaitsOn('Waits on:'), { ids: [], unparsed: ['(nothing named)'] });
  assert.deepEqual(readWaitsOn('This waits on: nothing in prose. It waits on WC-3 too.'), { ids: [], unparsed: [] });
  const held = holdReasons({ description: 'Waits on: WC-1, WC-2, WC-3' }, (id) => ({ 'wc-1': 'open', 'wc-2': 'closed' }[id] ?? 'unreadable'));
  assert.deepEqual(held, { reasons: ['waits on wc-1 (still open)', 'waits on wc-3 (could not be read)'], unreadable: true });
});

test('the build order: rework oldest first whatever its priority, then queued by priority then oldest', () => {
  const order = buildOrder([
    ticket(5, 'queued', { priority: 'low' }), ticket(6, 'queued', { priority: 'urgent' }), ticket(4, 'queued'),
    ticket(9, 'rework', { priority: 'urgent' }), ticket(2, 'rework', { priority: 'low' }), ticket(1, 'building'), ticket(3, 'requested'),
  ]).map((t) => t.id);
  assert.deepEqual(order, ['WC-2', 'WC-9', 'WC-6', 'WC-4', 'WC-5']);
});

test('queue --claimable prints the first ticket to take, and a skipped line for an open, an unreadable and a badly written Waits on', async () => {
  const fake = await fakeTracker({
    tickets: [
      ticket(1, 'building'),
      ticket(2, 'queued', { description: 'Waits on: WC-1' }), // open: on the open list, never read on its own
      ticket(3, 'queued', { description: 'Goal\n\nWaits on: WC-90', priority: 'high' }), // closed: read, Live
      ticket(4, 'queued', { description: 'Waits on: WC-91' }), // unreadable: the tracker fails
      ticket(5, 'queued', { description: 'Waits on: WC-1 and WC-2' }),
      ticket(6, 'rework', { priority: 'low' }),
      ticket(90, 'live'),
    ],
    unreadable: ['WC-91'],
  });
  try {
    const r = await run(['queue', '--claimable'], fake);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.deepEqual(r.out, [
      'WC-6\trework\tlow\t2026-11-06\tTicket 6',
      'WC-3\tqueued\thigh\t2026-11-03\tTicket 3',
    ]);
    assert.deepEqual(r.err, [
      'skipped WC-2: waits on wc-1 (still open)',
      'skipped WC-4: waits on wc-91 (could not be read)',
      'skipped WC-5: its Waits on: line names "WC-1 and WC-2", which is not a ticket id or link',
      '2 task(s) claimable by loop-build (rework then queued) in list 0 (first line is the one to take)',
      '  claim it: npm run wavecenter -- claim --task WC-6',
    ]);
    assert.ok(fake.requests.every((q) => q.method === 'GET'), 'queue writes nothing');
    assert.ok(fake.requests.some((q) => q.url === '/projects/wavecenter/tickets?open=true'));
    assert.ok(!fake.requests.some((q) => q.url === '/tickets/WC-1'), 'a ticket on the open list is known open without a read');
    assert.doesNotMatch(r.out.join('\n') + r.err.join('\n'), new RegExp(TOKEN));
  } finally { await fake.close(); }
});

test('queue lists open tickets, by status when asked; --claimable with --status is a usage mistake', async () => {
  const fake = await fakeTracker({ tickets: [ticket(1, 'queued', { priority: null }), ticket(2, 'in review'), ticket(3, 'queued', { priority: 'high' }), ticket(4, 'live')] });
  try {
    let r = await run(['queue'], fake);
    assert.equal(r.code, 0);
    assert.deepEqual(r.out.map((l) => l.split('\t')[0]), ['WC-3', 'WC-2', 'WC-1']);
    assert.equal(r.out[2], 'WC-1\tqueued\tnone\t2026-11-01\tTicket 1');
    r = await run(['queue', '--status', 'Queued'], fake);
    assert.deepEqual(r.out.map((l) => l.split('\t')[0]), ['WC-3', 'WC-1']);
    assert.equal(r.err.at(-1), '2 task(s) with status "Queued" in list 0 (first line is the one to take)');
    const before = fake.requests.length;
    r = await run(['queue', '--claimable', '--status', 'Queued'], fake);
    assert.equal(r.code, 2);
    assert.equal(fake.requests.length, before, 'nothing was asked of the tracker');
  } finally { await fake.close(); }
});

test('queue exits 1 when the queue cannot be read', async () => {
  const fake = await fakeTracker({ brokenList: true });
  try {
    const r = await run(['queue', '--claimable'], fake);
    assert.equal(r.code, 1);
    assert.match(r.err.join('\n'), /could not read the queue: .*HTTP 500/);
    assert.deepEqual(r.out, []);
  } finally { await fake.close(); }
});

const card = note(10, '@@ASKED ...\n@@NEEDED Your move: Reply\n\n' + MACHINE, '2026-11-29T15:00:00.000Z', DANE);

test('waiting --task: 3 on a ticket in Needs your input assigned to him, 0 on a Queued one', async () => {
  const fake = await fakeTracker({
    tickets: [
      ticket(7, 'needs your input', { assignee: DANE, comments: [card] }),
      ticket(8, 'queued', { comments: [note(11, 'PR opened: https://github.com/o/r/pull/40\n\n' + MACHINE, '2026-11-29T15:00:00.000Z')] }),
    ],
  });
  let asked = 0;
  const prState = (pr) => { asked += 1; return { number: pr.number, state: 'OPEN' }; };
  try {
    let r = await run(['waiting', '--task', 'WC-7'], fake, { prState });
    assert.equal(r.code, 3, r.err.join('\n'));
    assert.equal(r.out[0], 'WC-7\tneeds your input\tassigned: Dane\tlast word: a loop 11/29, 8:00 AM MT\tno PR\tWAITING ON DANE — "needs your input" is his lane, he is assigned, and the newest comment is not his\tTicket 7');
    assert.equal(r.err.at(-1), '1 ticket(s) waiting on Dane — checked 1 open ticket(s).');
    r = await run(['waiting', '--task', 'wc-8'], fake, { prState });
    assert.equal(r.code, 0);
    assert.match(r.out[0], /^WC-8\tqueued\tassigned: not Dane\t.*\tPR #40 not checked \(machine status\)\tNOT waiting on Dane — "queued" is a machine status/);
    assert.equal(asked, 0, 'GitHub is not asked about a machine status');
    assert.ok(fake.requests.every((q) => q.method === 'GET'));
  } finally { await fake.close(); }
});

test('waiting: his own answer, a merged PR and a standing merge word are not his; unassigned or unreadable cannot tell', async () => {
  const passed = note(20, 'REVIEW: PASSED — fine\n\n' + MACHINE, '2026-11-29T15:00:00.000Z');
  const fake = await fakeTracker({
    tickets: [
      ticket(1, 'needs your input', { assignee: DANE, comments: [card, note(12, 'A, please.', '2026-11-29T16:00:00.000Z', DANE)] }),
      ticket(2, 'ready to launch', { assignee: DANE, comments: [note(13, 'PR opened: https://github.com/o/r/pull/50', '2026-11-29T14:00:00.000Z'), passed] }),
      ticket(3, 'ready to launch', { assignee: DANE, comments: [passed, note(14, '**Merge!**', '2026-11-29T16:00:00.000Z', DANE), note(15, 'Still standing.\n\n' + MACHINE, '2026-11-29T17:00:00.000Z', DANE)] }),
      ticket(4, 'ready to launch', { assignee: null, comments: [passed] }),
    ],
    unreadable: ['WC-5'],
  });
  const prState = (pr) => ({ number: pr.number, state: 'MERGED' });
  try {
    const verdict = async (n) => { const r = await run(['waiting', '--task', `WC-${n}`], fake, { prState }); return { code: r.code, line: r.out[0] ?? '', err: r.err.join('\n') }; };
    let r = await verdict(1);
    assert.equal(r.code, 0);
    assert.match(r.line, /last word: Dane .*NOT waiting on Dane — his own comment is the newest word/);
    r = await verdict(2);
    assert.equal(r.code, 0);
    assert.match(r.line, /PR #50 merged\tNOT waiting on Dane — PR #50 is merged/);
    r = await verdict(3);
    assert.equal(r.code, 0);
    assert.match(r.line, /NOT waiting on Dane — his merge word \(comment 14\) still stands/);
    r = await verdict(4);
    assert.equal(r.code, 1);
    assert.match(r.line, /CANNOT TELL — "ready to launch" is his lane but he is NOT assigned/);
    r = await verdict(5);
    assert.equal(r.code, 1);
    assert.match(r.line, /^WC-5\t\?\t.*last word: \(unreadable\).*CANNOT TELL — the ticket itself could not be read/);
    assert.match(r.err, /could not read WC-5/);
  } finally { await fake.close(); }
});

test('waiting with no --task checks every open ticket in his two statuses, and says how many', async () => {
  const fake = await fakeTracker({
    tickets: [
      ticket(1, 'needs your input', { assignee: DANE, comments: [card] }),
      ticket(2, 'ready to launch', { assignee: DANE, comments: [note(13, 'PR opened: https://github.com/o/r/pull/50', '2026-11-29T14:00:00.000Z')] }),
      ticket(3, 'queued'),
      ticket(4, 'live', { assignee: DANE }),
    ],
  });
  try {
    const r = await run(['waiting'], fake, { prState: (pr) => ({ number: pr.number, state: null }) });
    assert.equal(r.code, 3);
    assert.deepEqual(r.out.map((l) => l.split('\t')[0]), ['WC-1', 'WC-2']);
    assert.match(r.out[1], /PR #50 could not check\tWAITING ON DANE — .*; PR #50's state could not be checked/);
    assert.equal(r.err.at(-1), '2 ticket(s) waiting on Dane — checked 2 open ticket(s) across list 0.');
  } finally { await fake.close(); }
});

test('the pieces of the verdict', () => {
  assert.equal(asInstruction('  **Merge!** ​'), 'merge');
  assert.equal(asInstruction('`ship  it`.'), 'ship it');
  assert.ok(isLoopComment('text\n\n\\[machine\\] posted by a loop'));
  assert.ok(isLoopComment('[bus-relay] moved it'));
  assert.ok(!isLoopComment('[machine] is what I quote first\nthen my own words'), 'a [machine] line counts only as the last line');
  const rules = { operatorId: DANE };
  assert.equal(waitingVerdict({ ticket: { status: 'queued' }, comments: [] }, rules).verdict, CANNOT_TELL, 'no assignee field is a partial read');
  assert.equal(waitingVerdict({ ticket: { status: 'needs your input', assignee: DANE }, comments: null }, rules).verdict, CANNOT_TELL);
  assert.equal(waitingVerdict({ ticket: { status: 'needs your input', assignee: DANE }, comments: [] }, rules).verdict, WAITING);
  assert.equal(waitingVerdict({ ticket: { status: 'in review', assignee: DANE }, comments: [] }, rules).verdict, NOT_WAITING);
});
