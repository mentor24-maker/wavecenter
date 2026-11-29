/**
 * WaveCenter's own door (WC-274), against a fake tracker: a local HTTP
 * server in the test that answers GET and PATCH /tickets/<id> the way the
 * real tracker does, and records every request it was sent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { CLASS_FIELDS, classLines, createTracker, readClassValue, readTicketId, setClass, tokenSecretName } from './tracker.mjs';
import { runDoorCommand } from './commands.mjs';

const TOKEN = 'fake-token-never-printed-7f3a';

/** A fake tracker. `tickets` by id; `opts.ignore` drops a field from a PATCH (to fake a write that did not stick). */
async function fakeTracker(tickets, opts = {}) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized', message: 'no such token.' });
    const m = /^\/tickets\/([A-Z]+-\d+)$/.exec(req.url);
    const t = m && tickets[m[1]];
    if (!t) return send(404, { error: 'not-found', message: `no ticket ${m?.[1]}.` });
    if (req.method === 'GET') return send(200, { ...t, comments: [] });
    if (req.method === 'PATCH') {
      if (body.outcome != null && t.status !== 'live') {
        return send(400, { error: 'outcome-on-open', message: `only a closed ticket has an ending; ${t.id} is Queued, so it cannot end "${body.outcome}". Nothing was saved.` });
      }
      for (const [k, v] of Object.entries(body)) if (k !== opts.ignore) t[k] = v;
      return send(200, { ticket: t, changed: true });
    }
    return send(405, { error: 'method' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { baseUrl, requests, close: () => new Promise((r) => server.close(r)) };
}

const ticket = (id, extra = {}) => ({ id, status: 'queued', type: null, startedBy: null, outcome: null, ...extra });

/** Run a door command against the fake, capturing what it printed. */
async function run(argv, fake, env = { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN }) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env, out: (l) => out.push(l), err: (l) => err.push(l),
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC' },
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('the values are the tracker\'s, and the word shown is Type, never Kind', () => {
  assert.deepEqual(CLASS_FIELDS.type.values, ['feature', 'fix', 'operational', 'documentation']);
  assert.deepEqual(CLASS_FIELDS.startedBy.values, ['operator', 'client', 'agent']);
  assert.deepEqual(CLASS_FIELDS.outcome.values, ['done', 'wont-do', 'duplicate', 'test']);
  assert.deepEqual(classLines({}), ['Type: none', 'Started By: none', 'How It Ended: none']);
  const both = readFileSync(new URL('./tracker.mjs', import.meta.url), 'utf8') + readFileSync(new URL('./commands.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(both, /\bKind:/);
});

test('a value is read the way the tracker keeps it; none clears; anything else is a problem', () => {
  assert.deepEqual(readClassValue('type', 'Feature'), { value: 'feature' });
  assert.deepEqual(readClassValue('outcome', "Won't Do"), { value: 'wont-do' });
  assert.deepEqual(readClassValue('outcome', 'wont_do'), { value: 'wont-do' });
  assert.deepEqual(readClassValue('startedBy', 'none'), { value: null });
  assert.match(readClassValue('type', 'banana').problem, /"banana" is not a type; the types are feature, fix, operational, documentation/);
  assert.match(readClassValue('startedBy', 'dane').problem, /operator, client, agent/);
});

test('a ticket id is this project\'s own, from an id or its page', () => {
  assert.deepEqual(readTicketId('wc-269', 'WC'), { id: 'WC-269' });
  assert.deepEqual(readTicketId('http://mac-mini.local:4180/t/WC-269', 'WC'), { id: 'WC-269' });
  assert.match(readTicketId('SP-12', 'WC').problem, /not a WaveCenter ticket/);
  assert.match(readTicketId('banana', 'WC').problem, /not a ticket id/);
});

test('the token is the lane\'s own seat, or the hand-run seat; never the operator\'s', () => {
  assert.equal(tokenSecretName({}), 'TRACKER_TOKEN_HAND_RUN');
  assert.equal(tokenSecretName({ TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_HANDOFF' }), 'TRACKER_TOKEN_LOOP_HANDOFF');
  assert.throws(() => tokenSecretName({ TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_OPERATOR' }), /machine seat/);
  assert.throws(() => tokenSecretName({ TRACKER_TOKEN_NAME: 'SUPABASE_SERVICE_ROLE_KEY' }), /machine seat/);
});

test('ticket-type prints the three lines from the tracker', async () => {
  const fake = await fakeTracker({ 'WC-269': ticket('WC-269', { startedBy: 'agent', type: 'feature' }) });
  try {
    const r = await run(['ticket-type', '--ticket', 'WC-269'], fake);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Type: feature\nStarted By: agent\nHow It Ended: none');
    assert.equal(fake.requests.length, 1);
    assert.equal(fake.requests[0].method, 'GET');
    assert.equal(fake.requests[0].auth, `Bearer ${TOKEN}`);
  } finally { await fake.close(); }
});

test('set-type writes only the fields given, reads back, and exits 0', async () => {
  const fake = await fakeTracker({ 'WC-5': ticket('WC-5', { startedBy: 'operator' }) });
  try {
    const r = await run(['set-type', '--ticket', 'WC-5', '--type', 'Fix'], fake);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(fake.requests.map((q) => q.method), ['PATCH', 'GET']);
    assert.deepEqual(fake.requests[0].body, { type: 'fix' });
    assert.match(r.out, /WC-5 saved and read back: http:\/\/mac-mini\.local:4180\/t\/WC-5/);
    assert.match(r.out, /Type: fix\nStarted By: operator\nHow It Ended: none/);
  } finally { await fake.close(); }
});

test('set-type --started-by none clears it', async () => {
  const fake = await fakeTracker({ 'WC-5': ticket('WC-5', { startedBy: 'agent' }) });
  try {
    const r = await run(['set-type', '--ticket', 'WC-5', '--started-by', 'none'], fake);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(fake.requests[0].body, { startedBy: null });
  } finally { await fake.close(); }
});

test('a value off the list exits 2 and makes no request', async () => {
  const fake = await fakeTracker({ 'WC-269': ticket('WC-269') });
  try {
    const r = await run(['set-type', '--ticket', 'WC-269', '--type', 'banana'], fake);
    assert.equal(r.code, 2);
    assert.match(r.err, /"banana" is not a type; the types are feature, fix, operational, documentation/);
    assert.match(r.err, /Nothing was written/);
    const r2 = await run(['set-type', '--ticket', 'WC-269', '--type', 'fix', '--ended', 'maybe'], fake);
    assert.equal(r2.code, 2);
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('a read-back that does not match exits 1 naming the field', async () => {
  const fake = await fakeTracker({ 'WC-7': ticket('WC-7') }, { ignore: 'startedBy' });
  try {
    const r = await run(['set-type', '--ticket', 'WC-7', '--type', 'fix', '--started-by', 'agent'], fake);
    assert.equal(r.code, 1);
    assert.match(r.err, /NOT saved: WC-7's Started By reads back as none, not agent/);
  } finally { await fake.close(); }
});

test('the tracker\'s own refusal is printed in plain words, exit 1', async () => {
  const fake = await fakeTracker({ 'WC-8': ticket('WC-8') });
  try {
    const r = await run(['set-type', '--ticket', 'WC-8', '--ended', 'done'], fake);
    assert.equal(r.code, 1);
    assert.match(r.err, /NOT saved: WC-8: the tracker answered HTTP 400: only a closed ticket has an ending/);
    assert.equal(fake.requests.length, 1, 'a refused write is not read back as if it saved');
  } finally { await fake.close(); }
});

test('an unknown ticket, a refused token and an unreachable tracker each exit 1, and the token is never printed', async () => {
  const fake = await fakeTracker({});
  try {
    const missing = await run(['ticket-type', '--ticket', 'WC-999'], fake);
    assert.equal(missing.code, 1);
    assert.match(missing.err, /could not read WC-999: the tracker answered HTTP 404/);
    const refused = await run(['ticket-type', '--ticket', 'WC-1'], fake, { TRACKER_TOKEN_HAND_RUN: 'wrong-token-also-secret' });
    assert.equal(refused.code, 1);
    assert.match(refused.err, /HTTP 401/);
    for (const r of [missing, refused]) assert.ok(!`${r.out}${r.err}`.includes(TOKEN) && !r.err.includes('wrong-token'));
  } finally { await fake.close(); }
  const gone = await run(['ticket-type', '--ticket', 'WC-1'], null);
  assert.equal(gone.code, 1);
  assert.match(gone.err, /could not reach the tracker/);
  const noToken = await run(['ticket-type', '--ticket', 'WC-1'], null, {});
  assert.equal(noToken.code, 1);
  assert.match(noToken.err, /needs a tracker token/);
});

test('usage mistakes exit 2 before any request', async () => {
  assert.equal((await run(['ticket-type'], null)).code, 2);
  assert.equal((await run(['ticket-type', '--ticket', 'SP-4'], null)).code, 2);
  assert.equal((await run(['set-type', '--ticket', 'WC-4'], null)).code, 2);
  assert.equal((await run(['set-type', '--ticket', 'WC-4', '--type'], null)).code, 2);
});

test('setClass with nothing to set asks nothing', async () => {
  const tracker = createTracker({ baseUrl: 'http://127.0.0.1:9', token: 'x', fetchImpl: () => { throw new Error('no request expected'); } });
  assert.equal((await setClass(tracker, 'WC-1', {})).ok, false);
});

test('the door never names the old loop copy (the ticket\'s grep finds nothing)', () => {
  const loopFolder = ['loop', '/'].join('');
  for (const name of readdirSync(new URL('.', import.meta.url))) {
    const text = readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');
    assert.ok(!text.includes(loopFolder), `${name} names the old loop copy`);
  }
});
