/**
 * The plain writes on WaveCenter's own door (WC-281), against a fake
 * tracker: a local HTTP server that keeps tickets the way the real tracker
 * does (comments, a description, a tag list guarded on `ifVersion`), records
 * every request, and can be told to drop a write (answer success, keep
 * nothing) so the read-back is what catches it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDoorCommand } from './commands.mjs';
import { MACHINE_LINE, branchLinks, stamped } from './write.mjs';
import { isMachineNote } from './read.mjs';

const TOKEN = 'fake-token-never-printed-5e7a';

/**
 * `drop`: 'comment' | 'description' | 'tags' answers success and keeps nothing.
 * `refuse`: answers HTTP 500 to every write. `raceTags`: n times, the tag
 * write is refused as moved (409) because someone else wrote in between.
 */
async function fakeTracker({ ticket, drop = null, refuse = false, raceTags = 0 } = {}) {
  const t = { version: 1, comments: [], tags: [], description: '', ...structuredClone(ticket) };
  const requests = [];
  let nextComment = 100;
  let races = raceTags;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized', message: 'no such token.' });
      const m = /^\/tickets\/([A-Z]+-\d+)(\/comments)?$/.exec(req.url);
      if (!m || m[1] !== t.id) return send(404, { error: 'not-found', message: `no ticket ${m?.[1]}.` });
      if (req.method === 'GET' && !m[2]) return send(200, t);
      if (refuse) return send(500, { error: 'boom', message: 'the store is down.' });
      if (req.method === 'POST' && m[2]) {
        const c = { id: nextComment++, ticket: t.id, parent: null, author: 25, body: body.body, createdAt: new Date().toISOString() };
        if (drop !== 'comment') { t.comments.push(c); t.version += 1; }
        return send(201, c);
      }
      if (req.method === 'PATCH' && !m[2]) {
        if (body.ifVersion !== undefined && body.ifVersion !== t.version) return send(409, { error: 'moved', message: `ticket ${t.id} has moved.` });
        if (body.tags && races > 0) { races -= 1; t.version += 1; return send(409, { error: 'moved', message: `ticket ${t.id} has moved.` }); }
        if (body.description !== undefined && drop !== 'description') t.description = body.description;
        if (body.tags !== undefined && drop !== 'tags') t.tags = body.tags;
        t.version += 1;
        return send(200, { ticket: t, changed: Object.keys(body) });
      }
      return send(405, { error: 'method' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, ticket: t, close: () => new Promise((r) => server.close(r)) };
}

async function run(argv, fake, { stdin, cwd } = {}) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), stdin, cwd,
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter' },
  });
  const all = [...out, ...err].join('\n');
  assert.ok(!all.includes(TOKEN), 'the token is never printed');
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const WC5 = { id: 'WC-5', project: 'wavecenter', name: 'A ticket to write on', status: 'building', description: '## Goal\nOld.', tags: ['from-wavecenter'] };

test('comment posts the note with the machine line, reads it back, and prints today\'s line', async () => {
  const fake = await fakeTracker({ ticket: WC5 });
  try {
    const r = await run(['comment', '--task', 'wc-5', '--body-file', '-'], fake, { stdin: 'A plain note.\n' });
    assert.equal(r.code, 0, r.err);
    const stored = fake.ticket.comments[0];
    assert.equal(stored.body, `A plain note.\n\n${MACHINE_LINE}`);
    assert.ok(isMachineNote(stored.body), 'the readers take it for a loop note, not Dane\'s word');
    assert.equal(r.out, `Comment 100 added to task WC-5 (${stored.body.length} characters, verified by reading it back).`);
    assert.deepEqual(fake.requests.map((q) => q.method), ['POST', 'GET']);
  } finally { await fake.close(); }
});

test('comment reads its body from a file too', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'door-write-'));
  const fake = await fakeTracker({ ticket: WC5 });
  try {
    writeFileSync(join(dir, 'note.md'), 'From a file.');
    const r = await run(['comment', '--task', 'WC-5', '--body-file', 'note.md'], fake, { cwd: dir });
    assert.equal(r.code, 0, r.err);
    assert.ok(fake.ticket.comments[0].body.startsWith('From a file.'));
  } finally { await fake.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a comment the tracker drops exits 1 and says it did not land', async () => {
  const fake = await fakeTracker({ ticket: WC5, drop: 'comment' });
  try {
    const r = await run(['comment', '--task', 'WC-5', '--body-file', '-'], fake, { stdin: 'Lost note.' });
    assert.equal(r.code, 1);
    assert.match(r.err, /Comment did NOT land intact: comment 100 is not on WC-5/);
    assert.equal(r.out, '');
  } finally { await fake.close(); }
});

test('describe replaces the description, reads it back, and prints today\'s line', async () => {
  const fake = await fakeTracker({ ticket: WC5 });
  try {
    const r = await run(['describe', '--task', 'WC-5', '--body-file', '-'], fake, { stdin: '## Goal\nNew.' });
    assert.equal(r.code, 0, r.err);
    assert.equal(fake.ticket.description, '## Goal\nNew.');
    assert.equal(r.out, 'Task WC-5: description replaced (12 characters, read back).');
    assert.deepEqual(fake.requests[0].body, { description: '## Goal\nNew.' });
  } finally { await fake.close(); }
});

test('a description the tracker drops exits 1 naming what reads back', async () => {
  const fake = await fakeTracker({ ticket: WC5, drop: 'description' });
  try {
    const r = await run(['describe', '--task', 'WC-5', '--body-file', '-'], fake, { stdin: 'A new spec.' });
    assert.equal(r.code, 1);
    assert.match(r.err, /NOT saved: WC-5's description reads back as 12 characters, not the 11 written/);
  } finally { await fake.close(); }
});

test('tag --add and --remove write the whole list guarded on the version, and read it back', async () => {
  const fake = await fakeTracker({ ticket: WC5 });
  try {
    let r = await run(['tag', '--task', 'WC-5', '--add', 'wont-do'], fake);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Task WC-5: tags now [from-wavecenter, wont-do].');
    assert.deepEqual(fake.requests[1].body, { tags: ['from-wavecenter', 'wont-do'], ifVersion: 1 });
    r = await run(['tag', '--task', 'WC-5', '--add', 'WONT-DO'], fake);
    assert.equal(r.out, 'Task WC-5: tags now [from-wavecenter, wont-do].', 'a tag already there is not added twice');
    r = await run(['tag', '--task', 'WC-5', '--remove', 'Wont-Do'], fake);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Task WC-5: tags now [from-wavecenter].');
  } finally { await fake.close(); }
});

test('a tag write raced once is read again and tried once more; twice is reported, never forced', async () => {
  let fake = await fakeTracker({ ticket: WC5, raceTags: 1 });
  try {
    const r = await run(['tag', '--task', 'WC-5', '--add', 'deferred'], fake);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(fake.ticket.tags, ['from-wavecenter', 'deferred']);
  } finally { await fake.close(); }
  fake = await fakeTracker({ ticket: WC5, raceTags: 2 });
  try {
    const r = await run(['tag', '--task', 'WC-5', '--add', 'deferred'], fake);
    assert.equal(r.code, 1);
    assert.match(r.err, /NOT saved: adding tag "deferred" on WC-5: the ticket changed under this write twice running/);
    assert.deepEqual(fake.ticket.tags, ['from-wavecenter']);
  } finally { await fake.close(); }
});

test('a tag the tracker drops exits 1 with today\'s words', async () => {
  const fake = await fakeTracker({ ticket: WC5, drop: 'tags' });
  try {
    let r = await run(['tag', '--task', 'WC-5', '--add', 'wont-do'], fake);
    assert.equal(r.code, 1);
    assert.equal(r.err, 'Tag "wont-do" did NOT stick.');
    r = await run(['tag', '--task', 'WC-5', '--remove', 'from-wavecenter'], fake);
    assert.equal(r.code, 1);
    assert.equal(r.err, 'Tag "from-wavecenter" is still on the task.');
  } finally { await fake.close(); }
});

test('a write the tracker refuses exits 1 with its own message', async () => {
  const fake = await fakeTracker({ ticket: WC5, refuse: true });
  try {
    const c = await run(['comment', '--task', 'WC-5', '--body-file', '-'], fake, { stdin: 'x' });
    assert.equal(c.code, 1);
    assert.match(c.err, /NOT posted: the comment on WC-5: the tracker answered HTTP 500: the store is down/);
    const d = await run(['describe', '--task', 'WC-5', '--body-file', '-'], fake, { stdin: 'x' });
    assert.equal(d.code, 1);
    assert.match(d.err, /NOT saved: WC-5's description: the tracker answered HTTP 500/);
  } finally { await fake.close(); }
});

test('an empty body exits 2 and makes no request', async () => {
  const fake = await fakeTracker({ ticket: WC5 });
  try {
    const c = await run(['comment', '--task', 'WC-5', '--body-file', '-'], fake, { stdin: '  \n\n' });
    assert.equal(c.code, 2);
    assert.match(c.err, /Refusing to post an empty comment\. Nothing was posted\./);
    const d = await run(['describe', '--task', 'WC-5', '--body-file', '-'], fake, { stdin: '' });
    assert.equal(d.code, 2);
    assert.equal(d.err, 'Refusing to replace the description with an empty body.');
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('usage mistakes exit 2 and make no request', async () => {
  const fake = await fakeTracker({ ticket: WC5 });
  try {
    for (const argv of [
      ['comment', '--body-file', '-'],
      ['comment', '--task', 'WC-5'],
      ['describe', '--task', 'SP-5', '--body-file', '-'],
      ['tag', '--task', 'WC-5'],
      ['tag', '--task', 'WC-5', '--add', 'a', '--remove', 'b'],
      ['tag', '--task', 'WC-5', '--add'],
      ['comment', '--task', 'WC-5', '--body-file', '/no/such/file.md'],
    ]) {
      const r = await run(argv, fake, { stdin: 'text' });
      assert.equal(r.code, 2, `${argv.join(' ')}: ${r.err}`);
    }
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('a GitHub link that names a branch is refused before anything is sent', async () => {
  const fake = await fakeTracker({ ticket: WC5 });
  try {
    const r = await run(['comment', '--task', 'WC-5', '--body-file', '-'], fake, { stdin: 'See https://github.com/o/r/blob/my-branch/a.md' });
    assert.equal(r.code, 2);
    assert.match(r.err, /by branch.*Nothing was posted\./);
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
  assert.deepEqual(branchLinks('https://github.com/o/r/blob/main/a.md and https://github.com/o/r/blob/abc1234/b.md'), []);
  assert.deepEqual(branchLinks('```\nhttps://github.com/o/r/tree/feature-x\n```'), [], 'a link inside a fenced block is quoted, not a link');
});

test('stamped adds the machine line once', () => {
  assert.equal(stamped('Hi.\n'), `Hi.\n\n${MACHINE_LINE}`);
  assert.equal(stamped(stamped('Hi.')), stamped('Hi.'));
});
