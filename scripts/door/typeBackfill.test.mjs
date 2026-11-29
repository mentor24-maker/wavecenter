/**
 * The type backfill (WC-277): the table reader, the plan, and the dry run
 * and --apply against a fake tracker that records every request.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { CLASS_FIELDS, readTicketId } from './tracker.mjs';
import { planBackfill, readClassTable, readClassTableFile } from './typeBackfill.mjs';
import { runDoorCommand } from './commands.mjs';

const TOKEN = 'fake-token-never-printed-91c2';
const HEAD = 'ticket\ttype\tstarted-by\tended\treplace\treason';
const table = (...lines) => [HEAD, ...lines].join('\n');

/** A fake tracker with a project list. `opts.ignore` drops a field from a PATCH (a write that did not stick). */
async function fakeTracker(tickets, opts = {}) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    requests.push({ method: req.method, url: req.url, body });
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { message: 'no such token.' });
    if (req.method === 'GET' && req.url === '/projects/wavecenter/tickets') return send(200, { tickets: Object.values(tickets) });
    const m = /^\/tickets\/([A-Z]+-\d+)$/.exec(req.url);
    const t = m && tickets[m[1]];
    if (!t) return send(404, { message: 'no ticket.' });
    if (req.method === 'GET') return send(200, { ...t, comments: [] });
    if (req.method === 'PATCH') {
      if (body.outcome != null && t.status !== 'live') return send(400, { message: 'only a closed ticket has an ending.' });
      for (const [k, v] of Object.entries(body)) if (k !== opts.ignore) t[k] = v;
      return send(200, { ticket: t });
    }
    return send(405, {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((r) => server.close(r)) };
}

const ticket = (id, extra = {}) => ({ id, status: 'live', type: null, startedBy: null, outcome: null, ...extra });

async function run(argv, fake, text) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l),
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter' },
    table: readClassTable(text, 'WC'),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('the table is read row by row; blank cells leave a field alone', () => {
  const { rows, problems } = readClassTable(table(
    '# a note',
    'WC-1\tfeature\toperator\tdone\t\tsomething new',
    'wc-2\t\tagent\t\tstarted-by\tleft alone',
  ), 'WC');
  assert.deepEqual(problems, []);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].wanted, { type: 'feature', startedBy: 'operator', outcome: 'done' });
  assert.equal(rows[1].id, 'WC-2');
  assert.deepEqual(rows[1].wanted, { startedBy: 'agent' });
  assert.deepEqual([...rows[1].replace], ['startedBy']);
});

test('a bad line is a problem with its line number, and the table is not used', () => {
  const { problems } = readClassTable(table(
    'WC-1\tbanana\toperator\tdone\t\tx',
    'SP-4\tfix\tagent\tdone\t\tx',
    'WC-1\tfix\tagent\tdone\t\tx',
    'WC-3\tfix\t\t\tstarted-by\tx',
    'WC-5\tfix\t\t\tcolour\tx',
  ), 'WC');
  assert.match(problems[0], /^line 2 \(WC-1\): "banana" is not a type/);
  assert.match(problems[1], /^line 3: SP-4 is not a WaveCenter ticket/);
  assert.match(problems[2], /^line 4: WC-1 is already on line 2/);
  assert.match(problems[3], /line 5 \(WC-3\): replace names Started By but the row gives it no value/);
  assert.match(problems[4], /line 6 \(WC-5\): "colour" in replace/);
  assert.match(readClassTable('ticket\tkind', 'WC').problems[0], /header must be/);
});

test('the plan never overwrites a set value without replace, and never ends an open ticket', () => {
  const { rows } = readClassTable(table(
    'WC-1\tfeature\toperator\tdone\t\tnew',
    'WC-2\tfix\toperator\tdone\t\tkept',
    'WC-3\tfix\toperator\tdone\tstarted-by\treplaced',
    'WC-4\tfeature\toperator\tdone\t\topen',
    'WC-5\tfeature\toperator\tdone\t\tsame',
    'WC-9\tfeature\toperator\tdone\t\tgone',
  ), 'WC');
  const plan = planBackfill(rows, [
    ticket('WC-1'),
    ticket('WC-2', { startedBy: 'agent' }),
    ticket('WC-3', { startedBy: 'agent' }),
    ticket('WC-4', { status: 'queued' }),
    ticket('WC-5', { type: 'feature', startedBy: 'operator', outcome: 'done' }),
    ticket('WC-6'),
    ticket('WC-7', { type: 'fix', startedBy: 'agent' }),
  ]);
  const by = Object.fromEntries(plan.map((e) => [e.id, e]));
  assert.deepEqual(by['WC-1'].fields, { type: 'feature', startedBy: 'operator', outcome: 'done' });
  assert.equal(by['WC-2'].action, 'refused');
  assert.match(by['WC-2'].why, /Started By is already agent/);
  assert.deepEqual(by['WC-3'].fields, { type: 'fix', startedBy: 'operator', outcome: 'done' });
  assert.equal(by['WC-4'].action, 'refused');
  assert.match(by['WC-4'].why, /queued, not closed/);
  assert.equal(by['WC-5'].action, 'unchanged');
  assert.equal(by['WC-6'].action, 'no-row');
  assert.equal(by['WC-6'].filed, false);
  assert.equal(by['WC-7'].filed, true);
  assert.equal(by['WC-9'].action, 'no-ticket');
  assert.deepEqual(plan.map((e) => e.id), ['WC-1', 'WC-2', 'WC-3', 'WC-4', 'WC-5', 'WC-6', 'WC-7', 'WC-9']);
});

test('the dry run is the default and writes nothing', async () => {
  const fake = await fakeTracker({ 'WC-1': ticket('WC-1'), 'WC-2': ticket('WC-2', { type: 'fix', startedBy: 'agent', outcome: 'done' }) });
  try {
    const r = await run(['type-backfill'], fake, table('WC-1\tfeature\toperator\tdone\t\tx', 'WC-2\tfix\tagent\tdone\t\tx'));
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /would change WC-1: Type none -> feature, Started By none -> operator, How It Ended none -> done/);
    assert.match(r.out, /dry run, nothing written\): 1 would change, 1 unchanged, 0 refused \(2 tickets\)/);
    assert.deepEqual(fake.requests.filter((q) => q.method !== 'GET'), []);
    assert.doesNotMatch(r.out + r.err, new RegExp(TOKEN));
  } finally { await fake.close(); }
});

test('--apply writes each differing ticket, reads it back, and counts', async () => {
  const fake = await fakeTracker({
    'WC-1': ticket('WC-1'),
    'WC-2': ticket('WC-2', { startedBy: 'agent' }),
    'WC-3': ticket('WC-3', { type: 'fix', startedBy: 'agent', outcome: 'done' }),
    'WC-4': ticket('WC-4', { type: 'feature', startedBy: 'agent' }),
  });
  try {
    const r = await run(['type-backfill', '--apply'], fake, table(
      'WC-1\tfeature\toperator\tdone\t\tx',
      'WC-2\tfix\toperator\tdone\t\tx',
      'WC-3\tfix\tagent\tdone\t\tx',
    ));
    assert.equal(r.code, 1, 'a refused row fails the run');
    assert.match(r.out, /changed WC-1: .* \(read back\)/);
    assert.match(r.err, /WC-2: refused, nothing written: Started By is already agent/);
    assert.match(r.out, /WC-4: not in the table, but it already has its Type and Started By; left alone/);
    assert.match(r.out, /1 written, 2 unchanged, 1 refused \(4 tickets\)/);
    const writes = fake.requests.filter((q) => q.method === 'PATCH');
    assert.deepEqual(writes.map((q) => q.url), ['/tickets/WC-1']);
    assert.deepEqual(writes[0].body, { type: 'feature', startedBy: 'operator', outcome: 'done' });
  } finally { await fake.close(); }
});

test('a write that does not stick is a failure, named', async () => {
  const fake = await fakeTracker({ 'WC-1': ticket('WC-1') }, { ignore: 'startedBy' });
  try {
    const r = await run(['type-backfill', '--apply'], fake, table('WC-1\tfeature\toperator\tdone\t\tx'));
    assert.equal(r.code, 1);
    assert.match(r.err, /WC-1: NOT saved: WC-1's Started By reads back as none, not operator/);
    assert.match(r.out, /0 written, 0 unchanged, 0 refused, 1 FAILED/);
  } finally { await fake.close(); }
});

test('a ticket missing its Type with no row fails the run; a table with problems asks nothing', async () => {
  const fake = await fakeTracker({ 'WC-1': ticket('WC-1'), 'WC-2': ticket('WC-2') });
  try {
    const r = await run(['type-backfill'], fake, table('WC-1\tfeature\toperator\tdone\t\tx'));
    assert.equal(r.code, 1);
    assert.match(r.err, /WC-2: not in the table and missing its Type or Started By/);
    const before = fake.requests.length;
    const bad = await run(['type-backfill', '--apply'], fake, table('WC-1\tbanana\t\t\t\tx'));
    assert.equal(bad.code, 2);
    assert.match(bad.err, /nothing was read or written/);
    assert.equal(fake.requests.length, before);
  } finally { await fake.close(); }
});

test('the committed table reads cleanly and every value is the tracker\'s own', () => {
  const { rows, problems } = readClassTableFile('WC');
  assert.deepEqual(problems, []);
  assert.ok(rows.length >= 295, `the table has ${rows.length} rows`);
  for (const row of rows) {
    assert.ok(!readTicketId(row.id, 'WC').problem);
    assert.ok(row.wanted.type, `${row.id} has a Type`);
    assert.ok(row.wanted.startedBy, `${row.id} has a Started By`);
    for (const [field, value] of Object.entries(row.wanted)) assert.ok(CLASS_FIELDS[field].values.includes(value));
    assert.ok(row.reason, `${row.id} says why`);
  }
  const numbers = rows.map((r) => Number(r.id.slice(3)));
  for (let n = 1; n <= 295; n += 1) assert.ok(numbers.includes(n), `WC-${n} has a row`);
});
