/**
 * The read commands on WaveCenter's own door (WC-279), against a fake
 * tracker: a local HTTP server that answers the way the real tracker does
 * (a ticket with its comments, its attachment list and bytes, and seats),
 * and records every request it was sent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDoorCommand } from './commands.mjs';
import { freeName, isMachineNote, mountainClock, newestMainMoved, recordedPr, sendBacks, trailOf, withoutMachineLine } from './read.mjs';

const TOKEN = 'fake-token-never-printed-91c2';
const MACHINE = "[machine] posted by a loop under Dane's token — not his word";

/** A fake tracker. `files[id]` lists `{ id, name, bytes, size? }` (size defaults to the bytes'). */
async function fakeTracker({ tickets = {}, files = {}, actors = {}, brokenList = false, brokenFile = null, cutFile = null, cutTicket = false } = {}) {
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, auth: req.headers.authorization });
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized', message: 'no such token.' });
    if (req.method !== 'GET') return send(405, { error: 'method' });
    let m = /^\/actors\/(\d+)$/.exec(req.url);
    if (m) return actors[m[1]] ? send(200, { id: Number(m[1]), kind: 'machine', name: actors[m[1]] }) : send(404, { error: 'not-found' });
    m = /^\/tickets\/([A-Z]+-\d+)(\/attachments(?:\/(\d+))?)?$/.exec(req.url);
    const t = m && tickets[m[1]];
    if (!t) return send(404, { error: 'not-found', message: `no ticket ${m?.[1]}.` });
    // A cut-off answer: the headers promise more bytes than ever arrive, then the connection drops.
    const cut = (body) => { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(body.length + 50) }); res.write(body); setTimeout(() => res.socket.destroy(), 20); };
    if (!m[2]) return cutTicket ? cut(Buffer.from(JSON.stringify(t).slice(0, 40))) : send(200, t);
    if (brokenList) return send(500, { error: 'boom', message: 'the attachment store is down.' });
    const list = files[m[1]] ?? [];
    if (!m[3]) return send(200, { ticket: m[1], attachments: list.map(({ id, name, bytes, size }) => ({ id, name, size: size ?? bytes.length, type: 'text/plain' })) });
    const f = list.find((x) => String(x.id) === m[3]);
    if (!f || Number(m[3]) === brokenFile) return send(404, { error: 'not-found', message: 'no such file.' });
    if (Number(m[3]) === cutFile) return cut(f.bytes);
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    return res.end(f.bytes);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((r) => server.close(r)) };
}

async function run(argv, fake, cwd) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), cwd,
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter' },
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const comment = (id, body, createdAt, extra = {}) => ({ id, ticket: 'WC-9', parent: null, author: 25, body, createdAt, ...extra });

const WC9 = {
  id: 'WC-9', project: 'wavecenter', number: 9, name: 'Read a ticket through our own door', description: '## Goal\nRead it.',
  status: 'in review', priority: 'normal', tags: ['from-wavecenter', 'wavecenter-door'], assignee: null,
  comments: [
    comment(1, 'PR opened: https://github.com/o/r/pull/10\n\n' + MACHINE, '2026-11-29T15:00:00.000Z'),
    comment(2, 'REVIEW: sent back to Rework — the test is missing\n\n' + MACHINE, '2026-11-29T15:10:00.000Z'),
    comment(3, 'MAIN MOVED: PR #11 -> PR #10 — conflict\n\nIt conflicts.', '2026-11-29T15:20:00.000Z'),
    comment(4, 'PR opened: https://github.com/o/r/pull/12', '2026-11-29T15:30:00.000Z'),
    comment(5, 'MAIN MOVED: PR #13 -> PR #12 — same-files', '2026-11-29T15:40:00.000Z'),
    comment(6, 'MAIN MOVED: PR #14 -> PR #99 — conflict', '2026-11-29T15:50:00.000Z'),
    comment(7, 'REVIEW: sent back to Rework — a reply, not part of the trail', '2026-11-29T15:55:00.000Z', { parent: 2 }),
    comment(8, 'REVIEW: PASSED — fine', '2026-11-29T15:56:00.000Z', { author: 1 }),
  ],
};

test('get prints the header lines today\'s command prints, read from the trail', async () => {
  const fake = await fakeTracker({ tickets: { 'WC-9': WC9 } });
  try {
    const r = await run(['get', '--task', 'wc-9'], fake);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, [
      'id:       WC-9',
      'name:     Read a ticket through our own door',
      'status:   in review',
      'priority: normal',
      'assigned: (nobody)',
      'tags:     from-wavecenter, wavecenter-door',
      'list:     wavecenter (wavecenter)',
      'pr:       https://github.com/o/r/pull/12',
      'rounds:   1 send-back(s) so far',
      'main:     moved — newest note: PR #13 merged, this branch same-files (comment 5)',
      'attachments: (none)',
      `url:      ${fake.baseUrl}/tickets/WC-9`,
      '---',
      '## Goal\nRead it.',
    ].join('\n'));
    assert.ok(fake.requests.every((q) => q.method === 'GET'), 'a read command writes nothing');
    assert.doesNotMatch(r.out + r.err, new RegExp(TOKEN));
  } finally { await fake.close(); }
});

test('get names the assignee, says none for an empty ticket, and never says (none) for files it could not read', async () => {
  const bare = { id: 'WC-3', project: 'wavecenter', name: 'Bare', description: '', status: 'queued', priority: null, tags: [], assignee: 7, comments: [] };
  const fake = await fakeTracker({ tickets: { 'WC-3': bare }, actors: { 7: 'Dane' }, brokenList: true });
  try {
    const r = await run(['get', '--task', 'WC-3'], fake);
    assert.equal(r.code, 0, 'an unreadable file list does not stop get');
    assert.match(r.out, /^priority: none$/m);
    assert.match(r.out, /^assigned: Dane \(7\)$/m);
    assert.match(r.out, /^tags: {5}\(none\)$/m);
    assert.match(r.out, /^pr: {7}\(none recorded\)$/m);
    assert.match(r.out, /^rounds: {3}0 send-back\(s\) so far$/m);
    assert.match(r.out, /^main: {5}\(no MAIN MOVED note\)$/m);
    assert.match(r.out, /^attachments: COULD NOT BE READ \(.*HTTP 500.*\); this ticket's files are unknown$/m);
    assert.match(r.err, /attachments FAILED/);
    assert.match(r.out, /---\n\(no body\)$/);
  } finally { await fake.close(); }
});

test('get lists each file; a ticket that cannot be read exits 1', async () => {
  const fake = await fakeTracker({ tickets: { 'WC-9': WC9 }, files: { 'WC-9': [{ id: 4, name: 'sketch.png', bytes: Buffer.from('abc') }] } });
  try {
    const r = await run(['get', '--task', 'WC-9'], fake);
    assert.match(r.out, /^attachments: sketch\.png \(3 bytes, attachment 4\)$/m);
    const missing = await run(['get', '--task', 'WC-404'], fake);
    assert.equal(missing.code, 1);
    assert.match(missing.err, /could not read WC-404: the tracker answered HTTP 404/);
  } finally { await fake.close(); }
});

test('task-name prints the name alone; an empty name exits 1', async () => {
  const fake = await fakeTracker({ tickets: { 'WC-9': WC9, 'WC-2': { ...WC9, id: 'WC-2', name: '  ' } } });
  try {
    assert.deepEqual(await run(['task-name', '--task', 'WC-9'], fake), { code: 0, out: 'Read a ticket through our own door', err: '' });
    const empty = await run(['task-name', '--task', 'WC-2'], fake);
    assert.equal(empty.code, 1);
    assert.match(empty.err, /empty name/);
  } finally { await fake.close(); }
});

test('comments prints the trail oldest first, in Mountain time, marking and trimming a machine\'s', async () => {
  const shuffled = { ...WC9, comments: [WC9.comments[3], WC9.comments[0], WC9.comments[6], WC9.comments[7]] };
  const fake = await fakeTracker({ tickets: { 'WC-9': shuffled }, actors: { 25: 'wavecenter loop-build', 1: 'Dane' } });
  try {
    const r = await run(['comments', '--task', 'WC-9'], fake);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, [
      '[11/29, 8:00 AM MT] wavecenter loop-build [machine] (25, comment 1):',
      'PR opened: https://github.com/o/r/pull/10',
      '---',
      '[11/29, 8:30 AM MT] wavecenter loop-build (25, comment 4):',
      'PR opened: https://github.com/o/r/pull/12',
      '---',
      '[11/29, 8:56 AM MT] Dane (1, comment 8):',
      'REVIEW: PASSED — fine',
      '---',
    ].join('\n'));
    assert.equal(r.err, '3 comment(s) on task WC-9');
  } finally { await fake.close(); }
});

test('attachments saves every file, never over one already there, and says so', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wc279-'));
  writeFileSync(join(dir, 'notes.txt'), 'already here');
  const fake = await fakeTracker({
    tickets: { 'WC-9': WC9 },
    files: { 'WC-9': [{ id: 1, name: 'notes.txt', bytes: Buffer.from('first') }, { id: 2, name: '../escape.png', bytes: Buffer.from([0, 1, 2, 255]) }] },
  });
  try {
    const r = await run(['attachments', '--task', 'WC-9', '--to', 'saved'], fake, dir);
    assert.equal(r.code, 0, r.err);
    const folder = join(dir, 'saved');
    assert.equal(r.out, `saved ${join(folder, 'notes.txt')} (5 bytes)\nsaved ${join(folder, 'escape.png')} (4 bytes)`);
    assert.equal(readFileSync(join(folder, 'notes.txt'), 'utf8'), 'first');
    assert.deepEqual([...readFileSync(join(folder, 'escape.png'))], [0, 1, 2, 255]);
    assert.match(r.err, /2 attachment\(s\) on WC-9 saved to/);
    // Again into the same folder: new names, nothing written over.
    const again = await run(['attachments', '--task', 'WC-9', '--to', folder], fake, dir);
    assert.equal(again.code, 0);
    assert.deepEqual(readdirSync(folder).sort(), ['escape-2.png', 'escape.png', 'notes-2.txt', 'notes.txt']);
    assert.equal(readFileSync(join(folder, 'notes.txt'), 'utf8'), 'first');
  } finally { await fake.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('attachments exits 1 naming each file that did not save, and when the list cannot be read', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wc279-'));
  const fake = await fakeTracker({
    tickets: { 'WC-9': WC9 },
    files: { 'WC-9': [{ id: 1, name: 'ok.txt', bytes: Buffer.from('ok') }, { id: 2, name: 'short.txt', bytes: Buffer.from('ab'), size: 9 }, { id: 3, name: 'gone.txt', bytes: Buffer.from('x') }] },
    brokenFile: 3,
  });
  try {
    const r = await run(['attachments', '--task', 'WC-9', '--to', dir], fake);
    assert.equal(r.code, 1);
    assert.match(r.out, /saved .*ok\.txt \(2 bytes\)/);
    assert.match(r.err, /NOT saved short\.txt \(attachment 2\): 2 bytes arrived, the tracker lists 9/);
    assert.match(r.err, /NOT saved gone\.txt \(attachment 3\): the tracker answered HTTP 404/);
    assert.match(r.err, /2 of 3 attachment\(s\) on WC-9 did NOT save: short\.txt, gone\.txt/);
    assert.deepEqual(readdirSync(dir), ['ok.txt']);
  } finally { await fake.close(); }
  const broken = await fakeTracker({ tickets: { 'WC-9': WC9 }, brokenList: true });
  try {
    const r = await run(['attachments', '--task', 'WC-9', '--to', dir], broken);
    assert.equal(r.code, 1);
    assert.match(r.err, /COULD NOT BE READ/);
  } finally { await broken.close(); rmSync(dir, { recursive: true, force: true }); }
  const none = await fakeTracker({ tickets: { 'WC-9': WC9 } });
  try {
    assert.deepEqual(await run(['attachments', '--task', 'WC-9', '--to', '/nowhere/at/all'], none), { code: 0, out: 'no attachments on WC-9; nothing to save', err: '' });
  } finally { await none.close(); }
});

test('a file cut off mid-download is named, the next file still saves, and the exit is 1', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wc279-'));
  const fake = await fakeTracker({
    tickets: { 'WC-9': WC9 },
    files: { 'WC-9': [{ id: 1, name: 'cut.txt', bytes: Buffer.from('half a file') }, { id: 2, name: 'after.txt', bytes: Buffer.from('whole') }] },
    cutFile: 1,
  });
  try {
    const r = await run(['attachments', '--task', 'WC-9', '--to', dir], fake);
    assert.equal(r.code, 1);
    assert.match(r.err, /NOT saved cut\.txt \(attachment 1\): the file did not arrive whole \(/);
    assert.match(r.out, /saved .*after\.txt \(5 bytes\)/);
    assert.match(r.err, /1 of 2 attachment\(s\) on WC-9 did NOT save: cut\.txt/);
    assert.deepEqual(readdirSync(dir), ['after.txt']);
  } finally { await fake.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a ticket answer cut off mid-body exits 1 with a plain reason, not a crash', async () => {
  const fake = await fakeTracker({ tickets: { 'WC-9': WC9 }, cutTicket: true });
  try {
    for (const cmd of ['get', 'comments', 'task-name']) {
      const r = await run([cmd, '--task', 'WC-9'], fake);
      assert.equal(r.code, 1, cmd);
      assert.match(r.err, /could not read WC-9: the tracker's answer did not arrive whole \(/, cmd);
      assert.ok(!r.err.includes(TOKEN), cmd);
    }
  } finally { await fake.close(); }
});

test('usage mistakes exit 2 before the tracker is asked anything', async () => {
  for (const argv of [['get'], ['comments', '--task'], ['task-name', '--task', 'SP-4'], ['attachments', '--task', 'WC-9']]) {
    const r = await run(argv, null);
    assert.equal(r.code, 2, argv.join(' '));
    assert.match(r.err, /usage: npm run wavecenter/);
  }
});

test('the trail readers', () => {
  const trail = trailOf(WC9);
  assert.deepEqual(trail.map((c) => c.id), [1, 2, 3, 4, 5, 6, 8], 'a threaded reply is not part of the trail');
  assert.deepEqual(recordedPr(trail), { url: 'https://github.com/o/r/pull/12', number: 12, comment: '4' });
  assert.equal(sendBacks(trail), 1);
  assert.deepEqual(newestMainMoved(trail, 10), { merged: 11, kind: 'conflict', comment: '3' });
  assert.equal(newestMainMoved(trail, 77), null);
  assert.equal(recordedPr([]), null);
  assert.ok(isMachineNote(`hi\n\n${MACHINE}\n\n`));
  assert.ok(isMachineNote('hi\n\\[machine\\] escaped'));
  assert.ok(!isMachineNote('[machine] first, then Dane spoke\nmine'));
  assert.equal(withoutMachineLine(`  hi\n\n${MACHINE}\n`), 'hi');
  assert.equal(withoutMachineLine('  just Dane  '), 'just Dane');
  // An escaped machine line is both spotted and taken off, the same way.
  const escaped = 'hi\n\n\\[machine\\] posted by a loop';
  assert.equal(isMachineNote(escaped), true);
  assert.equal(withoutMachineLine(escaped), 'hi');
  assert.equal(mountainClock('2026-07-04T18:05:00.000Z'), '7/4, 12:05 PM');
  assert.equal(freeName(tmpdir(), '..', new Set()), 'attachment');
});

test('the door reads nothing from the old copy of Spirality\'s code', () => {
  for (const f of readdirSync(new URL('.', import.meta.url))) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /loop\//, f);
  }
});
