/**
 * `main-moved` (WC-292): after a merge, every in-flight ticket hears whether
 * `main` moved under its branch. Run against a real test git repository (a
 * bare "origin" with branches that overlap, conflict, stay clear, or already
 * hold the merge), a fake tracker that keeps what is written to it (a local
 * HTTP server answering the way the real tracker does), and a fake `gh`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDoorCommand } from './commands.mjs';
import { judge, mainMovedNote, repoOfRemote, runGit, VERDICTS } from './mainMoved.mjs';
import { newestMainMoved, trailOf } from './read.mjs';

const TOKEN = 'fake-token-never-printed-292';
const MACHINE = "[machine] posted by a loop under Dane's token — not his word";
const REPO = 'o/r';
const SEAT = 30;

// ── The test repository ──────────────────────────────────────────────────

let dir;
let checkout;
let mergeCommit;

const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
};
function sh(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, env: ENV, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
const lines = (first) => `${first}\n${Array.from({ length: 11 }, (_, i) => `line ${i + 2}`).join('\n')}\n`;
const tenth = (last) => `line 1\n${Array.from({ length: 10 }, (_, i) => `line ${i + 2}`).join('\n')}\n${last}\n`;

function branch(work, name, file, text) {
  sh(work, 'checkout', '-q', '-b', name, 'main');
  writeFileSync(join(work, file), text);
  sh(work, 'commit', '-q', '-am', name);
  sh(work, 'push', '-q', 'origin', name);
  sh(work, 'checkout', '-q', 'main');
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'wc-main-moved-'));
  const origin = join(dir, 'origin.git');
  const work = join(dir, 'work');
  sh(dir, 'init', '-q', '--bare', origin);
  sh(dir, 'clone', '-q', origin, work);
  writeFileSync(join(work, 'a.txt'), lines('line 1'));
  writeFileSync(join(work, 'b.txt'), 'b\n');
  writeFileSync(join(work, 'c.txt'), 'c\n');
  sh(work, 'add', '.');
  sh(work, 'commit', '-q', '-m', 'start');
  sh(work, 'push', '-q', 'origin', 'main');
  branch(work, 'overlap', 'a.txt', tenth('line 12 changed by the overlap branch')); // same file, far from main's change
  branch(work, 'conflict', 'a.txt', lines('line 1 as the conflict branch has it')); // the very line main changes
  branch(work, 'unrelated', 'c.txt', 'c changed\n');
  // The merged PR: one squash commit on main.
  writeFileSync(join(work, 'a.txt'), lines('line 1 as the merged PR has it'));
  sh(work, 'commit', '-q', '-am', 'the merged PR (#1)');
  sh(work, 'push', '-q', 'origin', 'main');
  mergeCommit = sh(work, 'rev-parse', 'HEAD');
  branch(work, 'current', 'b.txt', 'b changed after the merge\n'); // already holds the merge
  // The relay's own checkout: a clone that has not fetched the branches yet.
  checkout = join(dir, 'checkout');
  sh(dir, 'clone', '-q', origin, checkout);
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** git in the checkout, its origin answering as the GitHub repository. */
const gitHere = (calls = []) => (args) => {
  calls.push(args);
  if (args[0] === 'remote' && args[1] === 'get-url') return { status: 0, stdout: `https://github.com/${REPO}.git\n`, stderr: '' };
  return runGit(args, checkout);
};

// ── The fake tracker and gh ─────────────────────────────────────────────

async function fakeTracker(tickets, { refuse = {} } = {}) {
  const requests = [];
  const byId = new Map(tickets.map((t) => [t.id, structuredClone(t)]));
  let next = 7000;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      requests.push({ method: req.method, url: req.url, body });
      const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized' });
      if (/^\/projects\/wavecenter\/tickets\?open=true$/.test(req.url) && req.method === 'GET') {
        return refuse.list ? send(500, { error: 'boom', message: 'list refused' })
          : send(200, { tickets: [...byId.values()].filter((t) => t.status !== 'live').map(({ comments, ...rest }) => rest) });
      }
      const m = /^\/tickets\/([A-Z0-9-]+)(\/comments)?$/.exec(req.url);
      const t = m && byId.get(m[1]);
      if (!t) return send(404, { error: 'not-found' });
      if (req.method === 'GET' && !m[2]) {
        if (refuse.get === t.id) return send(500, { error: 'boom', message: 'read refused' });
        // Dane moves it between the first read and the one just before the note.
        if (refuse.moveOnRead === t.id && (refuse.reads = (refuse.reads ?? 0) + 1) === 2) t.status = 'needs your input';
        return send(200, structuredClone(t));
      }
      if (req.method === 'POST' && m[2]) {
        if (refuse.comment === t.id) return send(500, { error: 'boom', message: 'comment refused' });
        const c = { id: next++, ticket: t.id, parent: null, author: SEAT, body: body.body, createdAt: new Date(Date.UTC(2026, 10, 30, 18, 0, 0) + next * 1000).toISOString() };
        if (refuse.garble === t.id) c.body = 'something else';
        t.comments.push(c);
        return send(201, c);
      }
      return send(405, { error: 'method' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    ticket: (id) => byId.get(id),
    writes: () => requests.filter((q) => q.method !== 'GET'),
    close: () => new Promise((r) => server.close(r)),
  };
}

/** gh: PR #1 merged into main at the test repository's merge commit; the open PRs and their branches. */
function fakeGh({ merged = { number: 1, url: `https://github.com/${REPO}/pull/1`, state: 'MERGED', baseRefName: 'main' }, open = {}, listFails = false } = {}) {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    if (args[1] === 'view') return { ok: true, stdout: JSON.stringify({ ...merged, mergeCommit: merged.state === 'MERGED' ? { oid: mergeCommit } : null }), stderr: '' };
    if (args[1] === 'list') {
      return listFails ? { ok: false, stdout: '', stderr: 'HTTP 502: Bad Gateway' }
        : { ok: true, stdout: JSON.stringify(Object.entries(open).map(([n, headRefName]) => ({ number: Number(n), headRefName }))), stderr: '' };
    }
    return { ok: false, stdout: '', stderr: `unexpected gh ${args.join(' ')}` };
  };
  return { gh, calls };
}

async function run(argv, fake, gh, git) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_RELAY', TRACKER_TOKEN_RELAY: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), gh, git,
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter', githubRepo: REPO },
  });
  assert.ok(![...out, ...err].some((l) => l.includes(TOKEN)), 'the token is never printed');
  return { code, out, err };
}

const ticket = (n, status, pr) => ({
  id: `WC-${n}`, project: 'wavecenter', name: `Ticket ${n}`, description: '', status, priority: 'normal', assignee: null,
  createdAt: '2026-11-29T12:00:00.000Z', tags: [],
  comments: pr == null ? [] : [{ id: n * 10, ticket: `WC-${n}`, parent: null, author: 25, body: `PR opened: https://github.com/${REPO}/pull/${pr}\n\n${MACHINE}`, createdAt: '2026-11-29T12:05:00.000Z' }],
});
const notes = (t) => t.comments.filter((c) => c.author === SEAT);
const lineOf = (out, id) => out.find((l) => l.startsWith(`${id}\t`))?.split('\t');

const OPEN = { 10: 'overlap', 11: 'conflict', 12: 'unrelated', 16: 'current', 17: 'overlap' };
const FLIGHT = () => [
  ticket(10, 'in review', 10), ticket(11, 'rework', 11), ticket(12, 'building', 12),
  ticket(13, 'ready to launch', 17), ticket(14, 'in review', 14), ticket(15, 'in review', null),
  ticket(16, 'in review', 16), ticket(1, 'in review', 1), ticket(18, 'queued', 10),
];

// ── The tests ───────────────────────────────────────────────────────────

test('after a merge: same files gets same-files, a branch that cannot merge gets conflict, an unrelated one no-overlap; each note reads back and a second run adds nothing', async () => {
  const fake = await fakeTracker(FLIGHT());
  const { gh } = fakeGh({ open: OPEN });
  try {
    const r = await run(['main-moved', '--merged', '1'], fake, gh, gitHere());
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(r.err.at(-1), 'main-moved: PR #1, 3 ticket(s) told.');

    assert.deepEqual(lineOf(r.out, 'WC-10'), ['WC-10', 'in review', 'PR #10', 'told: same-files (a.txt)', 'Ticket 10']);
    assert.deepEqual(lineOf(r.out, 'WC-11'), ['WC-11', 'rework', 'PR #11', 'told: conflict (a.txt)', 'Ticket 11']);
    assert.deepEqual(lineOf(r.out, 'WC-12'), ['WC-12', 'building', 'PR #12', 'told: no-overlap', 'Ticket 12']);
    assert.deepEqual(lineOf(r.out, 'WC-14'), ['WC-14', 'in review', 'PR #14', 'not open against main — nothing to tell', 'Ticket 14']);
    assert.deepEqual(lineOf(r.out, 'WC-15'), ['WC-15', 'in review', '-', 'no PR of this repository recorded — nothing to tell', 'Ticket 15']);
    assert.deepEqual(lineOf(r.out, 'WC-16'), ['WC-16', 'in review', 'PR #16', 'already contains PR #1 — nothing to tell', 'Ticket 16']);
    assert.equal(lineOf(r.out, 'WC-1'), undefined, 'the merged PR\'s own ticket is not told about itself');
    assert.equal(lineOf(r.out, 'WC-13'), undefined, "Dane's statuses are not told");
    assert.equal(lineOf(r.out, 'WC-18'), undefined, 'a Queued ticket is not in flight');

    const [same] = notes(fake.ticket('WC-10'));
    assert.match(same.body, /^MAIN MOVED: PR #1 -> PR #10 — same-files\n\n`main` moved under this ticket: PR #1 \(https:\/\/github\.com\/o\/r\/pull\/1\) just merged\.\nIt changed 1 file\(s\) PR #10 changes too: `a\.txt`\. .*re-runs `npm run verify` before review\./);
    assert.match(same.body, /\(Automatic — main-moved step\.\)\n\n\[machine\]/, 'stamped as a machine note');
    assert.match(notes(fake.ticket('WC-11'))[0].body, /^MAIN MOVED: PR #1 -> PR #11 — conflict\n[\s\S]*now conflicts in `a\.txt`/);
    assert.match(notes(fake.ticket('WC-12'))[0].body, /^MAIN MOVED: PR #1 -> PR #12 — no-overlap\n[\s\S]*Nothing to do now\./);
    for (const id of ['WC-13', 'WC-14', 'WC-15', 'WC-16', 'WC-1', 'WC-18']) assert.equal(notes(fake.ticket(id)).length, 0, `${id} got no note`);

    // What `get` prints on its main: line reads the same note.
    assert.deepEqual(newestMainMoved(trailOf(fake.ticket('WC-11')), 11), { merged: 1, kind: 'conflict', comment: String(notes(fake.ticket('WC-11'))[0].id) });

    const writes = fake.writes().length;
    const again = await run(['main-moved', '--merged', '1'], fake, gh, gitHere());
    assert.equal(again.code, 0, again.err.join('\n'));
    assert.deepEqual(lineOf(again.out, 'WC-10'), ['WC-10', 'in review', 'PR #10', 'already told about PR #1', 'Ticket 10']);
    assert.equal(fake.writes().length, writes, 'the second run wrote nothing');
  } finally { await fake.close(); }
});

test('--dry-run says what it would tell and writes nothing; the old door\'s --pr works too', async () => {
  const fake = await fakeTracker(FLIGHT());
  const { gh } = fakeGh({ open: OPEN });
  try {
    const r = await run(['main-moved', '--pr', '#1', '--dry-run'], fake, gh, gitHere());
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.deepEqual(lineOf(r.out, 'WC-11'), ['WC-11', 'rework', 'PR #11', 'would tell: conflict (a.txt)', 'Ticket 11']);
    assert.equal(r.err.at(-1), 'main-moved: PR #1, DRY RUN, nothing written.');
    assert.equal(fake.writes().length, 0);
  } finally { await fake.close(); }
});

test('a note that fails, does not read back, or a ticket that cannot be read: exit 1 naming it, and the other tickets are still told', async () => {
  const fake = await fakeTracker(FLIGHT(), { refuse: { comment: 'WC-10', garble: 'WC-11', get: 'WC-14' } });
  const { gh } = fakeGh({ open: OPEN });
  try {
    const r = await run(['main-moved', '--merged', '1'], fake, gh, gitHere());
    assert.equal(r.code, 1);
    assert.ok(r.err.includes('FAILED: WC-10: the same-files note about PR #1 FAILED to post (the tracker answered HTTP 500: comment refused)'), r.err.join('\n'));
    assert.ok(r.err.some((l) => /^FAILED: WC-11: the conflict note about PR #1 was posted \(id \d+\) but does not read back$/.test(l)), r.err.join('\n'));
    assert.ok(r.err.some((l) => /^FAILED: WC-14: could not be read \(the tracker answered HTTP 500: read refused\)/.test(l)), r.err.join('\n'));
    assert.deepEqual(lineOf(r.out, 'WC-12'), ['WC-12', 'building', 'PR #12', 'told: no-overlap', 'Ticket 12']);
    assert.equal(r.err.at(-1), 'main-moved: PR #1, 1 ticket(s) told.');
  } finally { await fake.close(); }
});

test('a ticket that moves into Dane\'s statuses before its note is left alone', async () => {
  const fake = await fakeTracker([ticket(10, 'in review', 10)], { refuse: { moveOnRead: 'WC-10' } });
  const { gh } = fakeGh({ open: OPEN });
  try {
    const r = await run(['main-moved', '--merged', '1'], fake, gh, gitHere());
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.deepEqual(lineOf(r.out, 'WC-10'), ['WC-10', 'in review', 'PR #10', 'moved to needs your input since the list was read — not told', 'Ticket 10']);
    assert.equal(fake.writes().length, 0);
  } finally { await fake.close(); }
});

test('nobody is told when the merge, the checkout, the fetch or the open PRs cannot be read; nothing in flight asks GitHub nothing', async () => {
  const fake = await fakeTracker(FLIGHT());
  try {
    const open = await run(['main-moved', '--merged', '1'], fake, fakeGh({ merged: { number: 1, state: 'OPEN', baseRefName: 'main' } }).gh, gitHere());
    assert.equal(open.code, 1);
    assert.ok(open.err.includes('FAILED: PR #1 is OPEN, not merged — no ticket was told'), open.err.join('\n'));

    const elsewhere = await run(['main-moved', '--merged', '1'], fake, fakeGh({ open: OPEN }).gh, (args) => (args[0] === 'remote' ? { status: 0, stdout: 'https://github.com/someone/else.git', stderr: '' } : runGit(args, checkout)));
    assert.ok(elsewhere.err.includes('FAILED: this checkout is someone/else, not o/r — no ticket was told'), elsewhere.err.join('\n'));

    const fetch = await run(['main-moved', '--merged', '1'], fake, fakeGh({ open: OPEN }).gh, (args) => (args[0] === 'fetch' ? { status: 128, stdout: '', stderr: 'fatal: unable to access' } : gitHere()(args)));
    assert.ok(fetch.err.includes('FAILED: git fetch failed (fatal: unable to access) — no ticket was told'), fetch.err.join('\n'));

    const list = await run(['main-moved', '--merged', '1'], fake, fakeGh({ listFails: true }).gh, gitHere());
    assert.ok(list.err.includes('FAILED: the open pull requests could not be listed (HTTP 502: Bad Gateway) — no ticket was told'), list.err.join('\n'));
    assert.equal(fake.writes().length, 0);
  } finally { await fake.close(); }

  const quiet = await fakeTracker([ticket(13, 'ready to launch', 17), ticket(18, 'queued', 10)]);
  const { gh, calls } = fakeGh({ open: OPEN });
  try {
    const r = await run(['main-moved', '--merged', '1'], quiet, gh, gitHere());
    assert.equal(r.code, 0);
    assert.deepEqual(r.out, []);
    assert.equal(calls.length, 0, 'GitHub is not asked when nobody is in flight');
    assert.equal(r.err[0], 'No ticket in Building, In review or Rework with an open PR — nobody to tell.');
  } finally { await quiet.close(); }
});

test('main-moved refuses a missing or bad PR number and a stray option, before the tracker is touched', async () => {
  for (const argv of [['main-moved'], ['main-moved', '--merged'], ['main-moved', '--merged', 'abc'], ['main-moved', '--merged', '1', '--dryrun']]) {
    const r = await run(argv, null, () => { throw new Error('gh must not run'); }, () => { throw new Error('git must not run'); });
    assert.equal(r.code, 2, argv.join(' '));
  }
});

test('the pieces: the verdict from what git said, the remote, and the note\'s first line', () => {
  const tree = (status, stdout, stderr = '') => ({ status, stdout, stderr });
  const id = 'a'.repeat(40);
  assert.equal(judge({ mergedFiles: ['a'], branchFiles: ['b'], tree: tree(0, id) }).verdict, VERDICTS.NO_OVERLAP);
  assert.deepEqual(judge({ mergedFiles: ['a', 'b'], branchFiles: ['b'], tree: tree(0, id) }), { verdict: VERDICTS.SAME_FILES, files: ['b'], reason: '' });
  assert.deepEqual(judge({ mergedFiles: ['a'], branchFiles: ['a'], tree: tree(1, `${id}\na`) }), { verdict: VERDICTS.CONFLICT, files: ['a'], reason: '' });
  // exit 1 with no tree id is a branch git could not find, never a conflict.
  assert.equal(judge({ mergedFiles: ['a'], branchFiles: ['a'], tree: tree(1, '', 'fatal: not a valid object name origin/x') }).verdict, VERDICTS.CANNOT_TELL);
  assert.equal(judge({ mergedFiles: null, branchFiles: ['a'], tree: tree(0, id) }).verdict, VERDICTS.CANNOT_TELL);
  assert.equal(judge({ mergedFiles: ['a'], branchFiles: null, tree: tree(0, id) }).verdict, VERDICTS.CANNOT_TELL);

  assert.equal(repoOfRemote('https://github.com/mentor24-maker/wavecenter.git\n'), 'mentor24-maker/wavecenter');
  assert.equal(repoOfRemote('git@github.com:o/r.git'), 'o/r');
  assert.equal(repoOfRemote('/tmp/origin.git'), '');

  const note = mainMovedNote({ merged: { number: 5, url: 'u' }, prNumber: 6, base: 'main', check: { verdict: 'cannot-tell', files: [], reason: 'why' } });
  assert.match(note, /^MAIN MOVED: PR #5 -> PR #6 — cannot-tell\n/);
  assert.match(note, /could not run \(why\)/);
});
