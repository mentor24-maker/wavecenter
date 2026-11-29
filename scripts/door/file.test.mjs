/**
 * Filing a ticket on WaveCenter's own door (WC-282), against a fake tracker:
 * a local HTTP server that files a ticket on POST /projects/<slug>/tickets
 * and answers GET /tickets/<id> the way the real tracker does, recording
 * every request it was sent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDoorCommand } from './commands.mjs';
import { blockquoteLines, checkFiling, readTags } from './file.mjs';

const TOKEN = 'fake-token-never-printed-5c1e';

/**
 * A fake tracker. `opts.mangle(ticket)` changes what is stored, to fake a
 * write that did not stick; `opts.refuse` answers the POST with that status.
 */
async function fakeTracker(opts = {}) {
  const requests = [];
  const tickets = {};
  let next = 300;
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized', message: 'no such token.' });
    const filing = /^\/projects\/([a-z0-9-]+)\/tickets$/.exec(req.url);
    if (filing && req.method === 'POST') {
      if (opts.refuse) return send(opts.refuse, { error: 'refused', message: 'no such status "Shipped".' });
      const id = `WC-${next++}`;
      const status = String(body.status).toLowerCase();
      let t = { id, project: filing[1], name: body.name, description: body.description, status, priority: body.priority ?? null, tags: body.tags ?? [], outcome: null, comments: [] };
      if (opts.mangle) t = opts.mangle(t);
      tickets[id] = t;
      return send(201, t);
    }
    const one = /^\/tickets\/([A-Z]+-\d+)$/.exec(req.url);
    if (one && req.method === 'GET' && tickets[one[1]]) return send(200, tickets[one[1]]);
    return send(404, { error: 'not-found', message: 'no such ticket.' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { baseUrl, requests, tickets, close: () => new Promise((r) => server.close(r)) };
}

const BODY = '## Goal\nFile it.\n\nWaveCenter task: 0000\n';

async function run(argv, fake, { stdin = BODY, cwd } = {}) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(['task', ...argv], {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), stdin, cwd,
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter' },
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('task files the ticket in WaveCenter\'s queue, reads it back, and prints the lines today\'s door prints', async () => {
  const fake = await fakeTracker();
  const dir = mkdtempSync(join(tmpdir(), 'wc282-'));
  try {
    const r = await run(['--name', 'A plain ticket name', '--body-file', '-', '--status', 'Queued', '--priority', 'High', '--tags', 'from-wavecenter, wavecenter-door', '--id-out', join(dir, 'id')], fake);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, [
      '',
      'Created task WC-300',
      `  ${fake.baseUrl}/tickets/WC-300`,
      '',
      'Verified by reading the task back:',
      '  name:        A plain ticket name',
      '  list:        wavecenter (wavecenter)',
      '  status:      queued',
      '  priority:    high',
      '  tags:        from-wavecenter, wavecenter-door',
      `  description: ${BODY.length} characters`,
    ].join('\n'));
    assert.equal(readFileSync(join(dir, 'id'), 'utf8'), 'WC-300');
    const post = fake.requests.find((q) => q.method === 'POST');
    assert.equal(post.url, '/projects/wavecenter/tickets');
    assert.deepEqual(post.body, { name: 'A plain ticket name', description: BODY, status: 'Queued', priority: 'high', tags: ['from-wavecenter', 'wavecenter-door'] });
    assert.ok(!`${r.out}${r.err}`.includes(TOKEN), 'the token is never printed');
  } finally { await fake.close(); }
});

test('with no --status the ticket is filed Queued, and a body file is read from the caller\'s folder', async () => {
  const fake = await fakeTracker();
  const dir = mkdtempSync(join(tmpdir(), 'wc282-'));
  try {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(dir, 'body.md'), BODY);
    const r = await run(['--name', 'Filed from a file', '--body-file', 'body.md'], fake, { stdin: undefined, cwd: dir });
    assert.equal(r.code, 0, r.err);
    assert.equal(fake.requests[0].body.status, 'queued');
    assert.match(r.out, /status: {6}queued/);
    assert.match(r.out, /priority: {4}\(none\)/);
  } finally { await fake.close(); }
});

test('a tag, status, name or body that did not stick exits 1 and says which, with the id still saved', async () => {
  const cases = [
    [(t) => ({ ...t, tags: ['from-wavecenter'] }), /TAGS DID NOT STICK: \[wavecenter-door\]/],
    [(t) => ({ ...t, status: 'requested' }), /STATUS DID NOT STICK: asked "Queued", got "requested"/],
    [(t) => ({ ...t, name: 'Something else' }), /NAME DID NOT STICK/],
    [(t) => ({ ...t, description: '' }), /BODY IS EMPTY/],
    [(t) => ({ ...t, description: 'cut short' }), /BODY DID NOT LAND INTACT/],
    [(t) => ({ ...t, project: 'spirality' }), /FILED IN THE WRONG QUEUE/],
    [(t) => ({ ...t, priority: 'normal' }), /PRIORITY DID NOT STICK/],
  ];
  for (const [mangle, said] of cases) {
    const fake = await fakeTracker({ mangle });
    const dir = mkdtempSync(join(tmpdir(), 'wc282-'));
    try {
      const r = await run(['--name', 'N', '--body-file', '-', '--status', 'Queued', '--priority', 'high', '--tags', 'from-wavecenter,wavecenter-door', '--id-out', join(dir, 'id')], fake);
      assert.equal(r.code, 1, String(said));
      assert.match(r.err, said);
      assert.equal(readFileSync(join(dir, 'id'), 'utf8'), 'WC-300', 'the id is written before the checks, so the filing is never lost');
    } finally { await fake.close(); }
  }
});

test('a refused filing exits 1 with the tracker\'s words, and writes no id', async () => {
  const fake = await fakeTracker({ refuse: 400 });
  const dir = mkdtempSync(join(tmpdir(), 'wc282-'));
  try {
    const r = await run(['--name', 'N', '--body-file', '-', '--status', 'Shipped', '--id-out', join(dir, 'id')], fake);
    assert.equal(r.code, 1);
    assert.match(r.err, /create task FAILED — the tracker answered HTTP 400: no such status "Shipped"/);
    assert.deepEqual(readdirSync(dir), []);
  } finally { await fake.close(); }
});

test('usage mistakes exit 2 and the tracker is never asked', async () => {
  const fake = await fakeTracker();
  try {
    const cases = [
      [['--body-file', '-'], {}, /--name/],
      [['--name', 'N'], {}, /--body-file/],
      [['--name', 'N', '--body-file', '-', '--list', '901'], {}, /no --list/],
      [['--name', 'N', '--body-file', '-', '--priority', 'urgent'], {}, /Urgent is reserved for Dane/],
      [['--name', 'N', '--body-file', '-', '--priority', 'soon'], {}, /"soon" is not a priority/],
      [['--name', 'N', '--body-file', '-'], { stdin: 'Intro\n> quoted\n' }, /blockquote lines \(2\)/],
      [['--name', 'N', '--body-file', '-'], { stdin: '   \n' }, /empty body/],
      [['--name', 'N', '--body-file', '-'], { stdin: 'See https://github.com/a/b/blob/my-branch/x.md' }, /by branch/],
      [['--name', 'N', '--body-file', '-', '--tags'], {}, /--tags needs a value/],
    ];
    for (const [argv, opts, said] of cases) {
      const r = await run(argv, fake, opts);
      assert.equal(r.code, 2, String(said));
      assert.match(r.err, said);
    }
    assert.equal(fake.requests.length, 0);
    const urgent = await run(['--name', 'N', '--body-file', '-', '--priority', 'urgent', '--operator-asked'], fake);
    assert.equal(urgent.code, 0, urgent.err);
  } finally { await fake.close(); }
});

test('the checks, as plain functions', () => {
  assert.deepEqual(blockquoteLines('a\n> b\n```\n> in a fence\n```\n  > c'), [2, 6]);
  assert.deepEqual(readTags(' a, ,b '), ['a', 'b']);
  assert.equal(readTags(undefined), undefined);
  assert.deepEqual(checkFiling({ name: ' N ', body: 'x' }).fields, { name: 'N', description: 'x', status: 'queued' });
});
