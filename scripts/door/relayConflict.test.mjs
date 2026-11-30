/**
 * WC-306: a conflicting PR on WaveCenter's own merge lane files a catch-up
 * ticket (once), and each merge the lane makes checks every other Ready to
 * launch PR against the new main with `git merge-tree`. Run against a fake
 * tracker that keeps what is written to it (filing included), a fake `gh`
 * and a fake `git`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { runDoorCommand } from './commands.mjs';
import { KINDS, catchUpName, filingPlan, findFiledCatchUp, readMergeTree, stallCheck } from './conflicts.mjs';

const TOKEN = 'fake-token-never-printed-306';
const MACHINE = "[machine] posted by a loop under Dane's token — not his word";
const DANE = 1;
const LOOP = 25;
const RELAY_SEAT = 28;
const REPO = 'o/r';
const OID = 'a'.repeat(40);

/** A tracker that keeps state and files tickets. `refuse.create` makes filing fail. */
async function fakeTracker(tickets, { refuse = {} } = {}) {
  const requests = [];
  const byId = new Map(tickets.map((t) => [t.id, structuredClone(t)]));
  let nextComment = 9000;
  let nextTicket = 900;
  let clock = Date.UTC(2026, 10, 29, 11, 0, 0);
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      requests.push({ method: req.method, url: req.url, body });
      const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized' });
      let m = /^\/projects\/wavecenter\/tickets(\?open=true)?$/.exec(req.url);
      if (m && req.method === 'GET') {
        return send(200, { tickets: [...byId.values()].filter((t) => !m[1] || t.status !== 'live').map(({ comments, ...rest }) => rest) });
      }
      if (m && req.method === 'POST') {
        if (refuse.create) return send(500, { error: 'boom', message: 'filing refused' });
        const id = `WC-${nextTicket++}`;
        const t = { id, project: 'wavecenter', name: body.name, description: body.description, status: body.status, priority: body.priority ?? 'normal', assignee: null, tags: [], comments: [], createdAt: new Date(clock += 1000).toISOString() };
        byId.set(id, t);
        return send(201, structuredClone(t));
      }
      m = /^\/tickets\/([A-Z0-9-]+)(\/comments)?$/.exec(req.url);
      const t = m && byId.get(m[1]);
      if (!t) return send(404, { error: 'not-found' });
      if (req.method === 'GET' && !m[2]) return send(200, structuredClone(t));
      if (req.method === 'POST' && m[2]) {
        if (body.parent == null && refuse.comment) return send(500, { error: 'boom', message: 'comment refused' });
        const c = { id: nextComment++, ticket: t.id, parent: body.parent ?? null, author: RELAY_SEAT, body: body.body, createdAt: new Date(clock += 1000).toISOString() };
        t.comments.push(c);
        return send(201, c);
      }
      if (req.method === 'PATCH' && !m[2]) {
        if (body.ifStatus && body.ifStatus !== t.status) return send(409, { error: 'conflict', message: `the ticket is "${t.status}".` });
        for (const k of ['status', 'assignee', 'outcome']) if (k in body) t[k] = body[k];
        return send(200, structuredClone(t));
      }
      return send(405, { error: 'method' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`, requests,
    ticket: (id) => byId.get(id),
    all: () => [...byId.values()],
    filed: () => [...byId.values()].filter((t) => Number(t.id.slice(3)) >= 900),
    writes: () => requests.filter((q) => q.method !== 'GET'),
    refuse,
    close: () => new Promise((r) => server.close(r)),
  };
}

/** A fake `gh`: `prs` maps a PR number to its JSON; merge turns it MERGED; `updateFails` names a conflict on update-branch. */
function fakeGh(prs, { updateFails = [] } = {}) {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    const n = Number(args[2]);
    const pr = prs[n];
    if (args[1] === 'merge') { Object.assign(pr, { state: 'MERGED', mergedAt: '2026-11-29T11:30:00Z' }); return { ok: true, stdout: '', stderr: '' }; }
    if (args[1] === 'update-branch') return updateFails.includes(n) ? { ok: false, stdout: '', stderr: 'merge conflict between base and head' } : { ok: true, stdout: '', stderr: '' };
    if (!pr) return { ok: false, stdout: '', stderr: `no pull requests found for ${n}` };
    return { ok: true, stdout: JSON.stringify(pr), stderr: '' };
  };
  return { gh, calls };
}

/** A fake `git`: `trees` maps a branch to its merge-tree answer ('clean', a file list, or 'broken'). */
function fakeGit(trees, { fetchFails = false } = {}) {
  const calls = [];
  const git = (args) => {
    calls.push(args);
    if (args[0] === 'fetch') return fetchFails ? { status: 128, stdout: '', stderr: 'fatal: could not read from remote' } : { status: 0, stdout: '', stderr: '' };
    const branch = String(args.at(-1)).replace(/^origin\//, '');
    const tree = trees[branch];
    if (tree === 'clean') return { status: 0, stdout: `${OID}\n`, stderr: '' };
    if (Array.isArray(tree)) return { status: 1, stdout: `${OID}\n${tree.join('\n')}\n`, stderr: '' };
    return { status: 128, stdout: '', stderr: `fatal: invalid reference: origin/${branch}` };
  };
  return { git, calls };
}

async function run(argv, fake, gh, git, nowIso = '2026-11-29T11:31:00.000Z') {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_RELAY', TRACKER_TOKEN_RELAY: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), gh, git,
    runStep: () => ({ status: 0, signal: null, error: null, stdout: 'ok', stderr: '' }),
    nowIso: () => nowIso,
    config: {
      apiUrl: fake.baseUrl, pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter',
      queueList: '0', operatorId: DANE, operatorName: 'Dane', mergeWords: ['merge'], loopTags: [], githubRepo: REPO,
      preMergeCommand: ['node', '../scripts/pre_merge.mjs'],
    },
  });
  assert.ok(![...out, ...err].some((l) => l.includes(TOKEN)), 'the token is never printed');
  return { code, out, err };
}

const ticket = (n, status, comments = [], extra = {}) => ({
  id: `WC-${n}`, project: 'wavecenter', name: `Ticket ${n}`, description: '', status, priority: 'normal',
  assignee: status === 'ready to launch' ? DANE : null, outcome: null,
  createdAt: `2026-11-${String(n % 28 + 1).padStart(2, '0')}T12:00:00.000Z`, tags: [], comments, ...extra,
});
const at = (minute) => `2026-11-29T10:${String(minute).padStart(2, '0')}:00.000Z`;
const c = (id, body, minute, author = LOOP, parent = null) => ({ id, ticket: 'x', parent, author, body, createdAt: at(minute) });
const prOpened = (id, n, minute = 1) => c(id, `PR opened: https://github.com/${REPO}/pull/${n}\n\n${MACHINE}`, minute);
const pass = (id, minute = 2) => c(id, `REVIEW: PASSED — PASS: looks good\n\n${MACHINE}`, minute);
const word = (id, minute = 3) => c(id, 'merge', minute, DANE);
const happy = (n) => [prOpened(n * 10 + 1, n), pass(n * 10 + 2), word(n * 10 + 3)];
const reviewed = (n) => [prOpened(n * 10 + 1, n), pass(n * 10 + 2)];
const green = (n, extra = {}) => ({
  number: n, state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', headRefOid: `abcdef${n}1234567890`,
  headRefName: `branch-${n}`, baseRefName: 'main', url: `https://github.com/${REPO}/pull/${n}`,
  statusCheckRollup: [{ __typename: 'CheckRun', name: 'verify', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: at(1) }],
  ...extra,
});
const conflicting = (n) => green(n, { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' });

function lineFor(out, id) {
  const lines = out.filter((l) => l.startsWith(`${id}\t`));
  assert.ok(lines.length, `no line for ${id} in:\n${out.join('\n')}`);
  const [, status, outcome, detail] = lines.at(-1).split('\t');
  return { status, outcome, detail, line: lines.at(-1), all: lines };
}
const notesOn = (t) => t.comments.filter((x) => x.author === RELAY_SEAT && x.parent == null);
const repliesOn = (t, parent) => t.comments.filter((x) => x.author === RELAY_SEAT && String(x.parent) === String(parent));

test('a conflicting PR under his word files one catch-up ticket and records it; a second pass files nothing and is quiet', async () => {
  const fake = await fakeTracker([ticket(40, 'ready to launch', happy(40))]);
  const { gh, calls } = fakeGh({ 40: conflicting(40) });
  const { git } = fakeGit({});
  try {
    const dry = await run(['relay', '--dry-run'], fake, gh, git);
    assert.equal(dry.code, 0, dry.err.join('\n'));
    assert.deepEqual([lineFor(dry.out, 'WC-40').outcome, lineFor(dry.out, 'WC-40').detail], ['would-file-catch-up',
      'PR #40: GitHub reports this branch as CONFLICTING, and this pass did not cross-check it against git — treated as a conflict because an unconfirmed conflict is still not something to merge — would file "Find out why PR #40 (branch-40) will not merge" as Queued in list 0 "Ticket 40"']);
    assert.equal(fake.writes().length, 0, 'a dry run writes nothing');

    const r = await run(['relay'], fake, gh, git);
    assert.equal(r.code, 0, r.err.join('\n'));
    const [filed] = fake.filed();
    assert.ok(filed, 'one ticket filed');
    assert.equal(fake.filed().length, 1);
    assert.equal(filed.name, 'Find out why PR #40 (branch-40) will not merge');
    assert.equal(filed.status, 'queued');
    assert.equal(filed.priority, 'high');
    assert.match(filed.description, /^## What is wrong\n\nGitHub reported that the branch conflicts with newer work on `main`, and no local check was attempted\./);
    assert.match(filed.description, /## The branch\n\n- PR: https:\/\/github\.com\/o\/r\/pull\/40\n- Branch: `branch-40`\n- Waiting ticket: http:\/\/127\.0\.0\.1:\d+\/tickets\/WC-40 — "Ticket 40"/);
    assert.match(filed.description, /FIRST find out whether `branch-40` and `main` actually conflict/);
    assert.match(filed.description, /## Do NOT ask Dane to say "merge" again\n\nDane already authorized it \(comment 403 on /);

    const t = fake.ticket('WC-40');
    assert.equal(t.status, 'ready to launch', 'his ticket stays where it is');
    const notes = notesOn(t);
    assert.equal(notes.length, 2, 'the CONFLICT TICKET FILED line and the hand-off note');
    assert.match(notes[0].body, new RegExp(`^CONFLICT TICKET FILED: PR #40 — ${fake.baseUrl.replace(/[.]/g, '\\.')}/tickets/${filed.id}\n\nFinding out why PR #40 will not merge is now ticket ${filed.id} in WaveCenter's queue`));
    assert.deepEqual(findFiledCatchUp(t.comments, 40), { id: filed.id, url: `${fake.baseUrl}/tickets/${filed.id}` });
    assert.match(notes[1].body, /^This ticket was not able to merge on the last attempt, because GitHub reported that the branch conflicts with newer work on `main`, and no local check was attempted\./);
    assert.match(notes[1].body, new RegExp(`Finding out is now ticket ${filed.id} \\(`));
    assert.match(notes[1].body, /Your merge command \(comment 403\) still stands/);
    const [marker] = repliesOn(t, 403);
    assert.match(marker.body, /^\[merge-on-comment\] refused: conflict hand-off on PR #40 — 2026-11-29T11:31:00\.000Z/);
    assert.equal(lineFor(r.out, 'WC-40').outcome, 'refused');
    assert.match(lineFor(r.out, 'WC-40').detail, new RegExp(`marker verified, catch-up ticket ${filed.id} "Ticket 40"$`));
    assert.ok(!calls.some((a) => a[1] === 'merge'), 'nothing merged');

    const writes = fake.writes().length;
    const again = await run(['relay'], fake, gh, git);
    assert.equal(again.code, 0, again.err.join('\n'));
    assert.equal(lineFor(again.out, 'WC-40').outcome, 'refused-quiet');
    assert.equal(fake.writes().length, writes, 'the second pass wrote nothing');
    assert.equal(fake.filed().length, 1, 'never a second ticket while one is worked');

    const dry2 = await run(['relay', '--dry-run'], fake, gh, git);
    assert.deepEqual([lineFor(dry2.out, 'WC-40').outcome, lineFor(dry2.out, 'WC-40').detail], ['refused-quiet',
      `PR #40: GitHub reports this branch as CONFLICTING, and this pass did not cross-check it against git — treated as a conflict because an unconfirmed conflict is still not something to merge — catch-up ticket ${filed.id} already on file; hand-off already said "Ticket 40"`]);
  } finally { await fake.close(); }
});

test('a Live catch-up with main moved again files a new one, naming the earlier one', async () => {
  const fake = await fakeTracker([ticket(41, 'ready to launch', happy(41))]);
  const { gh } = fakeGh({ 41: conflicting(41) });
  const { git } = fakeGit({});
  try {
    await run(['relay'], fake, gh, git);
    const [first] = fake.filed();
    fake.ticket(first.id).status = 'live';

    const dry = await run(['relay', '--dry-run'], fake, gh, git);
    assert.equal(lineFor(dry.out, 'WC-41').outcome, 'would-file-catch-up');
    assert.match(lineFor(dry.out, 'WC-41').detail, new RegExp(`as Queued in list 0 \\(the earlier catch-up ${first.id} is in Live; main moved again\\); hand-off already said "Ticket 41"$`));

    const r = await run(['relay'], fake, gh, git);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(fake.filed().length, 2);
    const second = fake.filed()[1];
    assert.equal(second.status, 'queued');
    assert.equal(lineFor(r.out, 'WC-41').outcome, 'filed');
    assert.match(lineFor(r.out, 'WC-41').detail, new RegExp(`catch-up ticket ${second.id} filed and recorded \\(the earlier catch-up ${first.id} is in Live; main moved again\\) \\(hand-off already said\\)`));
    const trail = notesOn(fake.ticket('WC-41')).at(-1);
    assert.match(trail.body, new RegExp(`^CONFLICT TICKET FILED: PR #41 — .*/tickets/${second.id}\n`));
    assert.match(trail.body, new RegExp(`The earlier catch-up, ticket ${first.id}, was finished \\(it is in Live\\), but \`main\` moved again`));

    const quiet = await run(['relay'], fake, gh, git);
    assert.equal(lineFor(quiet.out, 'WC-41').outcome, 'refused-quiet');
    assert.equal(fake.filed().length, 2, 'the new one is on file now');
  } finally { await fake.close(); }
});

test('a catch-up ticket filed but never recorded is found by its name, not filed twice', async () => {
  const name = 'Find out why PR #42 (branch-42) will not merge';
  const fake = await fakeTracker([ticket(42, 'ready to launch', happy(42)), ticket(500, 'building', [], { name })]);
  const { gh } = fakeGh({ 42: conflicting(42) });
  const { git } = fakeGit({});
  try {
    const dry = await run(['relay', '--dry-run'], fake, gh, git);
    assert.match(lineFor(dry.out, 'WC-42').detail, /catch-up ticket WC-500 already on file \(would record it on this ticket\)/);
    const r = await run(['relay'], fake, gh, git);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(fake.filed().length, 0);
    assert.equal(findFiledCatchUp(fake.ticket('WC-42').comments, 42).id, 'WC-500');
  } finally { await fake.close(); }
});

test('a filing the tracker refuses says so (exit 1), the note names nobody working on it, and the next pass files it', async () => {
  const fake = await fakeTracker([ticket(43, 'ready to launch', happy(43))], { refuse: { create: true } });
  const { gh } = fakeGh({ 43: conflicting(43) });
  const { git } = fakeGit({});
  try {
    const r = await run(['relay'], fake, gh, git);
    assert.equal(r.code, 1);
    assert.ok(r.err.some((l) => /WC-43: PR #43 conflicts, and filing the catch-up ticket FAILED \(.*filing refused/.test(l)), r.err.join('\n'));
    assert.match(lineFor(r.out, 'WC-43').detail, /, NO catch-up ticket "Ticket 43"$/);
    assert.match(notesOn(fake.ticket('WC-43'))[0].body, /\*\*Nothing is currently working on it\*\*/);

    fake.refuse.create = false;
    const again = await run(['relay'], fake, gh, git);
    assert.equal(again.code, 0, again.err.join('\n'));
    assert.equal(fake.filed().length, 1);
    assert.equal(lineFor(again.out, 'WC-43').outcome, 'filed');
  } finally { await fake.close(); }
});

test('a hand-off said a day ago with its catch-up still open is reported stuck, once a pass, and writes nothing', async () => {
  const fake = await fakeTracker([ticket(44, 'ready to launch', happy(44))]);
  const { gh } = fakeGh({ 44: conflicting(44) });
  const { git } = fakeGit({});
  try {
    await run(['relay'], fake, gh, git);
    const [filed] = fake.filed();
    const writes = fake.writes().length;
    const later = '2026-11-30T12:00:00.000Z';
    const dry = await run(['relay', '--dry-run'], fake, gh, git, later);
    assert.equal(lineFor(dry.out, 'WC-44').outcome, 'would-report-stalled');
    assert.match(lineFor(dry.out, 'WC-44').detail, new RegExp(`catch-up ticket ${filed.id} already on file; hand-off already said; STUCK: ticket ${filed.id} has been open 24 hours and nobody has established whether there is a conflict at all "Ticket 44"$`));
    assert.ok(dry.err.includes('\nMERGES STILL BLOCKED — THE CHECK NEVER RAN — 1 approved merge(s) are not moving:'), dry.err.join('\n'));
    const r = await run(['relay'], fake, gh, git, later);
    assert.equal(lineFor(r.out, 'WC-44').outcome, 'stalled');
    assert.ok(r.err.some((l) => l.startsWith(`  - WC-44 ("Ticket 44"): PR #44 has been waiting for somebody to find out whether it conflicts at all — filed as ${fake.baseUrl}/tickets/${filed.id}.`)), r.err.join('\n'));
    assert.equal(fake.writes().length, writes, 'nothing written');
  } finally { await fake.close(); }
});

test('a branch GitHub cannot catch up because of a conflict files its catch-up ticket too, with what GitHub said', async () => {
  const fake = await fakeTracker([ticket(45, 'ready to launch', happy(45))]);
  const { gh } = fakeGh({ 45: green(45, { mergeStateStatus: 'BEHIND' }) }, { updateFails: [45] });
  const { git } = fakeGit({});
  try {
    const r = await run(['relay'], fake, gh, git);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(fake.filed().length, 1);
    assert.match(lineFor(r.out, 'WC-45').detail, /^PR #45: the branch could not be caught up with main — explained in comment/);
    assert.match(notesOn(fake.ticket('WC-45')).at(-1).body, /GitHub said:\n```\nmerge conflict between base and head\n```/);
  } finally { await fake.close(); }
});

test('after a merge, every other Ready to launch PR is checked with git merge-tree: clean is said, a conflict files its ticket ahead of his word', async () => {
  const fake = await fakeTracker([
    ticket(50, 'ready to launch', happy(50)), // merges
    ticket(51, 'ready to launch', reviewed(51)), // clean in git; GitHub still says CONFLICTING
    ticket(52, 'ready to launch', reviewed(52)), // conflicts, and GitHub agrees
    ticket(53, 'ready to launch', reviewed(53)), // conflicts; GitHub has not caught up
    ticket(54, 'ready to launch', reviewed(54)), // git cannot find the branch
    ticket(55, 'in review', reviewed(55)), // not Ready to launch: not looked at
  ]);
  const { gh } = fakeGh({ 50: green(50), 51: conflicting(51), 52: conflicting(52), 53: green(53), 54: green(54), 55: green(55) });
  const { git, calls } = fakeGit({ 'branch-51': 'clean', 'branch-52': ['core/a.ts', 'core/b.ts'], 'branch-53': ['app/x.tsx'], 'branch-55': ['nope'] });
  try {
    const r = await run(['relay'], fake, gh, git);
    assert.equal(r.code, 1, 'the branch git could not check is listed and the exit is 1');
    assert.equal(lineFor(r.out, 'WC-50').all[0].split('\t')[2], 'merged');
    assert.deepEqual(calls[0], ['fetch', 'origin', '--quiet']);
    assert.deepEqual(calls[1], ['merge-tree', '--write-tree', '--name-only', '--no-messages', 'origin/main', 'origin/branch-51']);

    const clean = lineFor(r.out, 'WC-51').all[0].split('\t');
    assert.deepEqual(clean.slice(2), ['catch-up-locally', 'PR #51: GitHub reports this branch as CONFLICTING, but git merges main into branch-51 cleanly (merge-tree exit 0). The two sources disagree, so no conflict is claimed — his merge word catches the branch up before it merges "Ticket 51"']);

    const agree = lineFor(r.out, 'WC-52').all[0].split('\t');
    assert.equal(agree[2], 'ahead-conflict');
    assert.match(agree[3], /^PR #52: the branch conflicts with newer work on main — GitHub and git agree \(core\/a\.ts, core\/b\.ts\) — catch-up ticket WC-\d+ filed "Ticket 52"$/);
    const notYet = lineFor(r.out, 'WC-53').all[0].split('\t');
    assert.match(notYet[3], /^PR #53: the branch conflicts with newer work on main — git merge-tree says so \(app\/x\.tsx\); GitHub has not said so yet \(it reads MERGEABLE\) — catch-up ticket WC-\d+ filed/);
    assert.equal(lineFor(r.out, 'WC-54').all[0].split('\t')[2], 'ahead-unchecked');
    assert.ok(r.err.some((l) => /WC-54: PR #54 could not be checked against main after PR #50 merged \(the in-memory merge failed \(fatal: invalid reference: origin\/branch-54\)\)/.test(l)), r.err.join('\n'));
    assert.ok(!r.out.some((l) => l.startsWith('WC-55\t')), 'a ticket out of Ready to launch is not looked at');

    const filed = fake.filed();
    assert.deepEqual(filed.map((t) => t.name).sort(), ['Resolve the merge conflict on PR #52 (branch-52)', 'Resolve the merge conflict on PR #53 (branch-53)']);
    const for52 = filed.find((t) => t.name.includes('#52'));
    assert.match(for52.description, /`git merge-tree` on the relay machine says this branch and `main` have both changed the same lines, in: `core\/a\.ts`, `core\/b\.ts`\. It checked against `main` as it stood right after PR #50 merged/);
    assert.match(for52.description, /Catch `branch-52` up with `main`, resolve the overlap by hand, and push\./);
    assert.match(for52.description, /## Do NOT ask Dane for anything/);
    for (const id of ['WC-52', 'WC-53']) {
      assert.equal(fake.ticket(id).status, 'ready to launch', `${id} stays his`);
      assert.match(notesOn(fake.ticket(id))[0].body, /^CONFLICT TICKET FILED: PR #5[23] — .*\n\nResolving the conflict on PR #5[23] is now ticket/);
    }
    assert.equal(notesOn(fake.ticket('WC-51')).length, 0, 'a clean branch gets no note');

    // His word later on WC-52, GitHub still calling it a conflict: the ticket on file is found, never a second.
    fake.ticket('WC-52').comments.push(c(529, 'merge', 59, DANE));
    const word = await run(['relay'], fake, gh, git, '2026-11-29T11:40:00.000Z');
    assert.equal(fake.filed().length, 2, 'no second ticket');
    assert.match(lineFor(word.out, 'WC-52').detail, new RegExp(`catch-up ticket ${for52.id}`));
  } finally { await fake.close(); }
});

test('a failed fetch leaves every check unanswered, files nothing, and says so', async () => {
  const fake = await fakeTracker([ticket(60, 'ready to launch', happy(60)), ticket(61, 'ready to launch', reviewed(61))]);
  const { gh } = fakeGh({ 60: green(60), 61: conflicting(61) });
  const { git } = fakeGit({ 'branch-61': ['x'] }, { fetchFails: true });
  try {
    const r = await run(['relay'], fake, gh, git);
    assert.equal(r.code, 1);
    assert.match(lineFor(r.out, 'WC-61').all[0].split('\t')[3], /^PR #61: git fetch failed \(fatal: could not read from remote\)/);
    assert.equal(fake.filed().length, 0);
  } finally { await fake.close(); }
});

test('the pure rules: merge-tree reading, the filing plan, the stall clock', () => {
  assert.deepEqual(readMergeTree({ status: 0, stdout: `${OID}\n` }), { kind: 'clean', files: [], reason: '' });
  assert.deepEqual(readMergeTree({ status: 1, stdout: `${OID}\na.ts\nb.ts\n` }), { kind: 'conflict', files: ['a.ts', 'b.ts'], reason: '' });
  assert.equal(readMergeTree({ status: 1, stdout: '', stderr: 'fatal: bad ref' }).kind, 'cannot-tell', 'exit 1 with no tree is not a conflict');

  const trail = (id, n) => ({ id: 1, parent: null, body: `CONFLICT TICKET FILED: PR #${n} — http://x/tickets/${id}\n\nmore`, createdAt: at(1) });
  const name = catchUpName({ prNumber: 7, branch: 'b', kind: KINDS.UNCHECKED });
  assert.equal(filingPlan({ comments: [], prNumber: 7, open: [], name }).act, 'file');
  assert.equal(filingPlan({ comments: [trail('WC-9', 7)], prNumber: 7, open: [], name, filedStatus: 'in review' }).act, 'already-filed');
  assert.equal(filingPlan({ comments: [trail('WC-9', 7)], prNumber: 7, open: [], name, filedStatus: '' }).act, 'cannot-tell');
  assert.deepEqual(filingPlan({ comments: [trail('WC-9', 7)], prNumber: 7, open: [], name, filedStatus: 'ready to launch' }).refiledFrom, { id: 'WC-9', url: 'http://x/tickets/WC-9', status: 'Ready to launch' });
  assert.equal(filingPlan({ comments: [trail('WC-9', 8)], prNumber: 7, open: [], name }).act, 'file', 'another PR\'s trail is not this one\'s');
  assert.equal(filingPlan({ comments: [], prNumber: 7, open: [{ id: 'WC-3', name, status: 'live' }], name }).act, 'file', 'a finished twin is not on file');

  const filed = { id: 'WC-9', url: 'u' };
  assert.equal(stallCheck({ at: '2026-11-29T10:00:00Z', nowMs: Date.parse('2026-11-30T09:59:00Z'), filed, kind: KINDS.UNCHECKED }).stalled, false);
  assert.equal(stallCheck({ at: '2026-11-29T10:00:00Z', nowMs: Date.parse('2026-11-30T10:00:00Z'), filed, kind: KINDS.UNCHECKED }).stalled, true);
  assert.equal(stallCheck({ at: '', nowMs: 0, filed, kind: KINDS.UNCHECKED }).stalled, true, 'an unreadable time is stuck, never quiet');
  assert.equal(stallCheck({ at: '2026-11-29T10:00:00Z', nowMs: Date.parse('2026-11-29T10:01:00Z'), filed: null }).stalled, true, 'nothing filed is stuck at once');
});
