/**
 * `claim` and `pass-reconcile` on WaveCenter's own door (WC-285), against a
 * fake tracker (a local HTTP server keeping several tickets the way the real
 * tracker does: status, one assignee, comments, the `ifStatus` guard
 * answering 409) and a claim marker in a temp folder. Every exit code each
 * command can give is here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDoorCommand } from './commands.mjs';
import { handbackDestination, leftoverWorktrees, lockDirFor, markerBlocksClaim, readLock, readMarker, reconcileDecision, writeMarker } from './claim.mjs';
import { MACHINE_LINE } from './write.mjs';

const TOKEN = 'fake-token-never-printed-285c';
const MACHINE = 25;

/**
 * `drop`: 'status' | 'comment' answers success and keeps nothing.
 * `refuse`: HTTP 500 on every write. `race`: the first guarded write
 * answers 409, as when another loop moved the ticket in between.
 */
async function fakeTracker(tickets, { drop = null, refuse = false, race = false } = {}) {
  const store = new Map(tickets.map((t) => [t.id, { comments: [], assignee: null, description: '', ...structuredClone(t) }]));
  const requests = [];
  let nextComment = 900;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      requests.push({ method: req.method, url: req.url, body });
      const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { message: 'no such token.' });
      const actor = /^\/actors\/(\d+)$/.exec(req.url);
      if (actor) return send(200, { id: Number(actor[1]), kind: 'machine', name: 'loop-build' });
      const m = /^\/tickets\/([A-Z]+-\d+)(\/comments)?$/.exec(req.url);
      const t = m && store.get(m[1]);
      if (!t) return send(404, { message: `no ticket ${m?.[1]}.` });
      if (req.method === 'GET' && !m[2]) return send(200, t);
      if (refuse) return send(500, { message: 'the store is down.' });
      if (req.method === 'POST' && m[2]) {
        const c = { id: nextComment++, ticket: t.id, parent: null, author: MACHINE, body: body.body, createdAt: new Date().toISOString() };
        if (drop !== 'comment') t.comments.push(c);
        return send(201, c);
      }
      if (req.method === 'PATCH' && !m[2]) {
        if (body.ifStatus !== undefined && race) { race = false; return send(409, { message: `ticket ${t.id} has moved.` }); }
        if (body.ifStatus !== undefined && body.ifStatus !== t.status) return send(409, { message: `ticket ${t.id} has moved.` });
        if (body.status !== undefined && drop !== 'status') t.status = body.status;
        if (body.assignee !== undefined) t.assignee = body.assignee;
        return send(200, { ticket: t });
      }
      return send(405, { message: 'method' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, store, close: () => new Promise((r) => server.close(r)) };
}

const writes = (fake) => fake.requests.filter((q) => q.method !== 'GET');
const tempDir = () => mkdtempSync(join(tmpdir(), 'wc-claim-'));
const OURS = Object.freeze({ dir: '/logs/wavecenter-loop-build.lock', state: 'ours', why: 'this pass runs under the build runner (pid 4242)' });
const HELD = Object.freeze({ dir: '/logs/wavecenter-loop-build.lock', state: 'held', why: 'a build runner (pid 4242) is running and this session is not under it' });
const FREE = Object.freeze({ dir: '/logs/wavecenter-loop-build.lock', state: 'free', why: 'no build runner holds the lock' });

/** A marker file in a temp folder; `record` written as given (or raw text). */
function markerFile(record) {
  const file = join(tempDir(), 'loop-pass-claim.json');
  if (record !== undefined) writeFileSync(file, typeof record === 'string' ? record : `${JSON.stringify(record, null, 2)}\n`);
  return file;
}

async function run(argv, fake, { lock = OURS, file = markerFile(), worktrees } = {}) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), markerFile: file, lock,
    worktrees: worktrees ?? (() => ({ worktrees: [] })),
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter', operatorId: 1, loopTags: [] },
  });
  const all = [...out, ...err].join('\n');
  assert.ok(!all.includes(TOKEN), 'the token is never printed');
  return { code, out: out.join('\n'), err: err.join('\n'), file };
}

const T10 = { id: 'WC-10', name: 'Build the thing', status: 'queued' };

// ── claim ───────────────────────────────────────────────────────────────────

test('claim under the runner writes the marker first, moves Queued to Building guarded, and prints today\'s lines (exit 0)', async () => {
  const fake = await fakeTracker([{ ...T10, assignee: 7 }]);
  try {
    const r = await run(['claim', '--task', 'wc-10'], fake);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Task WC-10: "queued" -> "building", assigned: (nobody) (verified from the write response).');
    assert.match(r.err, /\(pass marker written for WC-10: the next loop-build pass hands it back if this one does not finish\)/);
    assert.match(r.err, /claiming WC-10 out of "queued" \(guarded on that exact status\)/);
    const marker = JSON.parse(readFileSync(r.file, 'utf8'));
    assert.deepEqual(Object.keys(marker), ['task', 'skill', 'at', 'pid']);
    assert.equal(marker.task, 'WC-10');
    assert.equal(marker.skill, 'loop-build');
    assert.ok(Math.abs(Date.parse(marker.at) - Date.now()) < 60_000, 'stamped at the claim');
    assert.equal(marker.pid, process.pid);
    const patch = writes(fake);
    assert.equal(patch.length, 1);
    assert.deepEqual(patch[0].body, { status: 'building', assignee: null, ifStatus: 'queued' });
    assert.equal(fake.store.get('WC-10').status, 'building');
  } finally { await fake.close(); }
});

test('claim takes Rework too; a hand-run session (lock held or free) claims without writing a marker', async () => {
  for (const lock of [HELD, FREE]) {
    const fake = await fakeTracker([{ ...T10, status: 'rework' }]);
    try {
      const r = await run(['claim', '--task', 'WC-10'], fake, { lock });
      assert.equal(r.code, 0, r.err);
      assert.match(r.err, new RegExp(`\\(no pass marker: ${lock.why.replace(/[()]/g, '\\$&')}, so this is not a build runner's pass\\)`));
      assert.equal(existsSync(r.file), false);
      assert.equal(fake.store.get('WC-10').status, 'building');
    } finally { await fake.close(); }
  }
});

test('claim refuses a ticket not in Rework or Queued (exit 3) and writes nothing', async () => {
  for (const status of ['building', 'in review', 'needs your input', 'requested', 'live']) {
    const fake = await fakeTracker([{ ...T10, status }]);
    try {
      const r = await run(['claim', '--task', 'WC-10'], fake);
      assert.equal(r.code, 3, `${status}: ${r.err}`);
      assert.match(r.err, new RegExp(`NOT claimed: "WC-10" is "${status}", which loop-build may not claim\\.`));
      assert.match(r.err, /Claimable statuses, in drain order: Rework, Queued\. Take the next task\./);
      assert.equal(writes(fake).length, 0);
      assert.equal(existsSync(r.file), false);
    } finally { await fake.close(); }
  }
});

test('claim: a Waits on: ticket still open exits 3, one that cannot be read exits 1, a Live one lets it through', async () => {
  let fake = await fakeTracker([{ ...T10, description: 'Goal\n\nWaits on: WC-9\n' }, { id: 'WC-9', status: 'in review' }]);
  try {
    const r = await run(['claim', '--task', 'WC-10'], fake);
    assert.equal(r.code, 3);
    assert.equal(r.err, 'NOT claimed: "WC-10" waits on wc-9 (still open). Nothing was written. Take the next task.');
    assert.equal(writes(fake).length, 0);
    assert.equal(existsSync(r.file), false);
  } finally { await fake.close(); }

  fake = await fakeTracker([{ ...T10, description: 'Waits on: WC-404' }]);
  try {
    const r = await run(['claim', '--task', 'WC-10'], fake);
    assert.equal(r.code, 1);
    assert.equal(r.err, 'NOT claimed: "WC-10" waits on wc-404 (could not be read). Nothing was written.');
    assert.equal(writes(fake).length, 0);
  } finally { await fake.close(); }

  fake = await fakeTracker([{ ...T10, description: 'Waits on: WC-9' }, { id: 'WC-9', status: 'live' }]);
  try {
    const r = await run(['claim', '--task', 'WC-10'], fake);
    assert.equal(r.code, 0, r.err);
  } finally { await fake.close(); }
});

test('claim refused at its guard (the ticket moved in between) exits 3 and clears the marker it wrote', async () => {
  const fake = await fakeTracker([T10], { race: true });
  try {
    const r = await run(['claim', '--task', 'WC-10'], fake);
    assert.equal(r.code, 3);
    assert.match(r.err, /NOT moved: expected status "Queued" but the tracker refused the write/);
    assert.match(r.err, /\(pass marker cleared: the claim of WC-10 was refused, so this pass holds nothing\)/);
    assert.equal(existsSync(r.file), false);
  } finally { await fake.close(); }
});

test('claim never writes over a marker still owed a hand-back (exit 1), and does over a spent one', async () => {
  const stranded = { task: 'WC-11', skill: 'loop-build', at: '2026-11-29T20:00:00.000Z', pid: 1 };
  const cases = [
    { name: 'still Building', tickets: [T10, { id: 'WC-11', status: 'building' }], marker: stranded, why: /the claim marker names WC-11, still in Building/ },
    { name: 'unreadable ticket', tickets: [T10], marker: stranded, why: /the claim marker names WC-11, whose status could not be read/ },
    { name: 'corrupt marker', tickets: [T10], marker: '{ not json', why: /the claim marker cannot be read \(the marker is not valid JSON\)/ },
  ];
  for (const c of cases) {
    const fake = await fakeTracker(c.tickets);
    try {
      const file = markerFile(c.marker);
      const before = readFileSync(file, 'utf8');
      const r = await run(['claim', '--task', 'WC-10'], fake, { file });
      assert.equal(r.code, 1, c.name);
      assert.match(r.err, c.why, c.name);
      assert.match(r.err, /Stop this pass: run `npm run wavecenter -- pass-reconcile`/);
      assert.equal(readFileSync(file, 'utf8'), before, `${c.name}: the marker is untouched`);
      assert.equal(writes(fake).length, 0, `${c.name}: nothing written`);
    } finally { await fake.close(); }
  }

  const fake = await fakeTracker([T10, { id: 'WC-11', status: 'in review' }]);
  try {
    const file = markerFile(stranded);
    const r = await run(['claim', '--task', 'WC-10'], fake, { file });
    assert.equal(r.code, 0, r.err);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).task, 'WC-10', 'a marker whose ticket moved on is replaced');
  } finally { await fake.close(); }
});

test('claim: a status that does not stick exits 1 and keeps the marker; usage mistakes exit 2 and ask nothing', async () => {
  let fake = await fakeTracker([T10], { drop: 'status' });
  try {
    const r = await run(['claim', '--task', 'WC-10'], fake);
    assert.equal(r.code, 1);
    assert.match(r.err, /Status did NOT stick: asked for "Building", WC-10 reads back "queued"\./);
    assert.equal(existsSync(r.file), true, 'kept: the next reconcile sees it moved nowhere and clears it');
  } finally { await fake.close(); }

  fake = await fakeTracker([T10]);
  try {
    for (const argv of [['claim'], ['claim', '--task'], ['claim', '--task', 'SP-10']]) {
      const r = await run(argv, fake);
      assert.equal(r.code, 2, argv.join(' '));
    }
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

// ── pass-reconcile ──────────────────────────────────────────────────────────

const claimAt = '2026-11-29T20:05:00.000Z'; // 1:05 PM Mountain time
const MARKED = { task: 'WC-12', skill: 'loop-build', at: claimAt, pid: 31337 };

test('pass-reconcile with no marker: nothing to do (exit 0), the tracker is not asked', async () => {
  const fake = await fakeTracker([]);
  try {
    const r = await run(['pass-reconcile'], fake);
    assert.equal(r.code, 0);
    assert.equal(r.out, 'No claim was left behind by the previous pass.');
    assert.equal(r.err, `build lock ${OURS.dir}: ours (${OURS.why})`);
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('pass-reconcile run by hand while the runner runs leaves the marker alone (exit 0), asking nothing', async () => {
  const fake = await fakeTracker([{ id: 'WC-12', status: 'building' }]);
  try {
    const file = markerFile(MARKED);
    const r = await run(['pass-reconcile'], fake, { lock: HELD, file });
    assert.equal(r.code, 0);
    assert.equal(r.out, `LEFT ALONE — ${HELD.why}, and WC-12 may be the ticket it is building. The claim stands.`);
    assert.equal(existsSync(file), true);
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('pass-reconcile: an unreadable lock, marker or status is COULD NOT TELL (exit 2), and the marker stays', async () => {
  const cases = [
    { lock: { dir: '/x', state: 'unreadable', why: 'the build lock exists but names no readable pid' }, marker: MARKED, tickets: [{ id: 'WC-12', status: 'building' }], why: /the build lock exists but names no readable pid, so whether WC-12's pass is still running cannot be told/ },
    { lock: OURS, marker: '{"skill":"loop-build"}', tickets: [], why: /the marker names no task/ },
    { lock: OURS, marker: 'garbage', tickets: [], why: /the marker is not valid JSON/ },
    { lock: OURS, marker: MARKED, tickets: [], why: /the status of WC-12 could not be read, so nothing was moved/ },
  ];
  for (const c of cases) {
    const fake = await fakeTracker(c.tickets);
    try {
      const file = markerFile(c.marker);
      const r = await run(['pass-reconcile'], fake, { lock: c.lock, file });
      assert.equal(r.code, 2, r.out);
      assert.match(r.out, /^COULD NOT TELL: /);
      assert.match(r.out, c.why);
      assert.match(r.out, /Nothing was moved; the marker is left in place\.$/);
      assert.equal(existsSync(file), true);
      assert.equal(writes(fake).length, 0);
    } finally { await fake.close(); }
  }
});

test('pass-reconcile clears a stale marker whose ticket was handed on (exit 0), moving nothing', async () => {
  const fake = await fakeTracker([{ id: 'WC-12', status: 'in review' }]);
  try {
    const file = markerFile(MARKED);
    const r = await run(['pass-reconcile'], fake, { file });
    assert.equal(r.code, 0);
    assert.equal(r.out, 'Cleared a stale claim marker — WC-12 is "in review" — the pass handed it on.');
    assert.equal(existsSync(file), false);
    assert.equal(writes(fake).length, 0);
  } finally { await fake.close(); }
});

test('pass-reconcile hands a stranded ticket with no PR back to Queued, guarded, with one note naming the claim time and the leftover worktree (exit 3)', async () => {
  for (const lock of [OURS, FREE]) {
    const fake = await fakeTracker([{ id: 'WC-12', status: 'building', assignee: MACHINE }]);
    try {
      const file = markerFile(MARKED);
      const claimedMs = Date.parse(claimAt);
      const worktrees = () => ({
        worktrees: [
          { path: '/wt/wc-12-thing', branch: 'wc-12-thing', createdMs: claimedMs + 60_000, pushed: false, dirty: true },
          { path: '/wt/pushed', branch: 'pushed', createdMs: claimedMs + 60_000, pushed: true, dirty: false },
          { path: '/wt/much-later', branch: 'later', createdMs: claimedMs + 3_600_000, pushed: false, dirty: false },
        ],
      });
      const r = await run(['pass-reconcile'], fake, { lock, file, worktrees });
      assert.equal(r.code, 3, r.err);
      assert.equal(r.out, 'THE PREVIOUS PASS DROPPED ITS TICKET — WC-12 is still "Building" and the pass that claimed it is gone — nothing claims from Building, so it would sit there forever. Handed back to Queued.');
      const [patch, note] = writes(fake);
      assert.deepEqual(patch.body, { status: 'queued', assignee: null, ifStatus: 'building' });
      assert.equal(fake.store.get('WC-12').status, 'queued');
      assert.equal(fake.store.get('WC-12').assignee, null);
      assert.match(note.body.body, /^Put back in Queued: the build pass that claimed this ticket at 11\/29, 1:05 PM MT ended without handing it on/);
      assert.match(note.body.body, /Why Queued: no pull request was recorded on it\./);
      assert.match(note.body.body, /- worktree \/wt\/wc-12-thing, branch wc-12-thing, with uncommitted edits/);
      assert.doesNotMatch(note.body.body, /\/wt\/pushed|\/wt\/much-later/);
      assert.match(note.body.body, /Nothing was deleted: no worktree, no branch\./);
      assert.ok(note.body.body.endsWith(MACHINE_LINE), 'the note carries the machine line');
      assert.equal(existsSync(file), false, 'the marker is spent');
      assert.match(r.err, /WC-12: note 900 read back/);
    } finally { await fake.close(); }
  }
});

test('pass-reconcile sends a stranded ticket that has a PR to Rework', async () => {
  const fake = await fakeTracker([{
    id: 'WC-12', status: 'building',
    comments: [{ id: 5, parent: null, author: MACHINE, body: 'PR opened: https://github.com/o/r/pull/77', createdAt: '2026-11-29T19:00:00.000Z' }],
  }]);
  try {
    const r = await run(['pass-reconcile'], fake, { file: markerFile(MARKED), worktrees: () => ({ problem: 'git is not there', worktrees: [] }) });
    assert.equal(r.code, 3, r.err);
    assert.match(r.out, /Handed back to Rework\.$/);
    assert.equal(fake.store.get('WC-12').status, 'rework');
    const note = writes(fake)[1].body.body;
    assert.match(note, /Why Rework: it already has a pull request, so the next pass finishes that one\./);
    assert.match(note, /The worktrees could not be listed \(git is not there\)/);
  } finally { await fake.close(); }
});

test('pass-reconcile: a hand-back that does not stick exits 1 and keeps the marker for the next pass', async () => {
  for (const opts of [{ refuse: true }, { race: true }, { drop: 'status' }]) {
    const fake = await fakeTracker([{ id: 'WC-12', status: 'building' }], opts);
    try {
      const file = markerFile(MARKED);
      const r = await run(['pass-reconcile'], fake, { file });
      assert.equal(r.code, 1, JSON.stringify(opts));
      assert.match(r.err, /WC-12: NOT moved \(.+\)\. The marker stays, so the next pass tries again\./);
      assert.equal(existsSync(file), true);
    } finally { await fake.close(); }
  }
});

test('pass-reconcile: a move that stuck with a note that did not save exits 1, and the marker is spent', async () => {
  const fake = await fakeTracker([{ id: 'WC-12', status: 'building' }], { drop: 'comment' });
  try {
    const file = markerFile(MARKED);
    const r = await run(['pass-reconcile'], fake, { file });
    assert.equal(r.code, 1);
    assert.match(r.err, /WC-12: moved to Queued, but its note did NOT save \(comment 900 not found on read-back\)\./);
    assert.equal(fake.store.get('WC-12').status, 'queued');
    assert.equal(existsSync(file), false);
  } finally { await fake.close(); }
});

test('pass-reconcile: a marker with no claim time still hands back, and the note leaves the time out', async () => {
  const fake = await fakeTracker([{ id: 'WC-12', status: 'building' }]);
  try {
    const r = await run(['pass-reconcile'], fake, { file: markerFile({ task: 'WC-12' }) });
    assert.equal(r.code, 3, r.err);
    assert.match(writes(fake)[1].body.body, /^Put back in Queued: the build pass that claimed this ticket ended without/);
  } finally { await fake.close(); }
});

// ── the pieces ──────────────────────────────────────────────────────────────

test('readLock: ours, held, free and unreadable, from a real lock folder', () => {
  const logs = tempDir();
  const dir = lockDirFor({ logDir: logs, project: 'wavecenter' });
  assert.equal(dir, join(logs, 'wavecenter-loop-build.lock'));
  assert.equal(lockDirFor({ logDir: '~/loop-logs', project: 'wavecenter', home: '/Users/x' }), '/Users/x/loop-logs/wavecenter-loop-build.lock');
  assert.equal(readLock(dir).state, 'free');
  mkdirSync(dir);
  writeFileSync(join(dir, 'pid'), 'not a pid\n');
  assert.equal(readLock(dir).state, 'unreadable');
  writeFileSync(join(dir, 'pid'), `${process.pid}\n`);
  assert.equal(readLock(dir, { runnerPid: String(process.pid), ancestors: () => [] }).state, 'ours');
  assert.equal(readLock(dir, { runnerPid: '', ancestors: () => [process.pid] }).state, 'ours', 'an ancestor counts');
  assert.equal(readLock(dir, { runnerPid: '', ancestors: () => [] }).state, 'held');
  assert.equal(readLock(dir, { runnerPid: '', alive: () => false }).state, 'free');
});

test('the marker reads back what it wrote, and never invents a claim time', () => {
  const file = markerFile();
  assert.equal(writeMarker(file, { task: 'WC-3', at: claimAt, pid: 9 }), null);
  assert.deepEqual(readMarker(file), { found: true, why: '', record: { task: 'WC-3', skill: 'loop-build', at: claimAt, pid: 9 } });
  assert.equal(readMarker(markerFile({ task: 'WC-3' })).record.at, null);
  assert.deepEqual(readMarker(join(tempDir(), 'none.json')), { found: false, record: null, why: '' });
  assert.match(writeMarker(join(tempDir(), 'no', 'such', 'folder.json'), { task: 'WC-3' }), /ENOENT/);
});

test('the decisions: blocking a claim, reconciling, the destination, the worktree window', () => {
  const marker = { found: true, record: { task: 'WC-1', at: claimAt } };
  assert.equal(markerBlocksClaim({ marker: { found: false }, task: 'WC-2' }), null);
  assert.equal(markerBlocksClaim({ marker, task: 'wc-1', markedStatus: '' }), null, 'its own ticket, any case');
  assert.equal(markerBlocksClaim({ marker, task: 'WC-2', markedStatus: 'live' }), null);
  assert.match(markerBlocksClaim({ marker, task: 'WC-2', markedStatus: 'Building' }), /still in Building/);
  assert.equal(reconcileDecision({ marker, lock: FREE, status: 'Building' }).action, 'handback');
  assert.equal(reconcileDecision({ marker, lock: undefined, status: 'building' }).action, 'unreadable');
  assert.deepEqual(handbackDestination(null).status, 'rework');
  const at = Date.parse(claimAt);
  const w = (mins, pushed = false) => ({ path: `/w${mins}`, createdMs: at + mins * 60_000, pushed });
  assert.deepEqual(leftoverWorktrees([w(-6), w(-4), w(19), w(21), w(1, true)], at).map((x) => x.path), ['/w-4', '/w19']);
  assert.deepEqual(leftoverWorktrees([w(1)], NaN), []);
});
