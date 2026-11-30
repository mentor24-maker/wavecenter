/**
 * `relay` for real (WC-291): WaveCenter's own merge lane carries out Dane's
 * merge word. Run against a fake tracker that keeps what is written to it
 * (a local HTTP server answering the way the real tracker does: comments
 * with `parent` for replies, `ifStatus` answering 409, How It Ended only on
 * a closed ticket), a fake `gh` that can merge, and a fake pre-merge step.
 * Every case runs two passes: the second must add nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { runDoorCommand } from './commands.mjs';
import { lastLines, readStepResult, squashMergeArgs, stepEnvironment } from './relay.mjs';

const TOKEN = 'fake-token-never-printed-291';
const MACHINE = "[machine] posted by a loop under Dane's token — not his word";
const DANE = 1;
const LOOP = 25;
const RELAY_SEAT = 28;
const REPO = 'o/r';
const STEP = ['node', '../scripts/pre_merge.mjs'];

/** A tracker that keeps state. `refuse` makes one kind of call fail: { move, moveConflict, outcome, comment, reply, outcomeSticks, get }. */
async function fakeTracker(tickets, { refuse = {} } = {}) {
  const requests = [];
  const byId = new Map(tickets.map((t) => [t.id, structuredClone(t)]));
  let nextComment = 9000;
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
      m = /^\/tickets\/([A-Z0-9-]+)(\/comments)?$/.exec(req.url);
      const t = m && byId.get(m[1]);
      if (!t) return send(404, { error: 'not-found' });
      if (req.method === 'GET' && !m[2]) return refuse.get ? send(500, { error: 'boom', message: 'read refused' }) : send(200, structuredClone(t));
      if (req.method === 'POST' && m[2]) {
        if (body.parent != null && refuse.reply) return send(500, { error: 'boom', message: 'reply refused' });
        if (body.parent == null && refuse.comment) return send(500, { error: 'boom', message: 'comment refused' });
        const c = { id: nextComment++, ticket: t.id, parent: body.parent ?? null, author: RELAY_SEAT, body: body.body, createdAt: new Date(Date.UTC(2026, 10, 29, 11, 0, 0) + nextComment * 1000).toISOString() };
        t.comments.push(c);
        return send(201, c);
      }
      if (req.method === 'PATCH' && !m[2]) {
        if (body.ifStatus && 'status' in body && refuse.moveConflict) return send(409, { error: 'conflict', message: 'the ticket moved.' });
        if (body.ifStatus && body.ifStatus !== t.status) return send(409, { error: 'conflict', message: `the ticket is "${t.status}", not "${body.ifStatus}".` });
        if ('status' in body && refuse.move) return send(500, { error: 'boom', message: 'move refused' });
        if ('outcome' in body && refuse.outcome) return send(500, { error: 'boom', message: 'outcome refused' });
        if ('outcome' in body && t.status !== 'live' && body.outcome != null) return send(400, { error: 'not-closed', message: 'How It Ended is only for a closed ticket.' });
        for (const k of ['status', 'assignee']) if (k in body) t[k] = body[k];
        if ('outcome' in body && !refuse.outcomeSticks) t.outcome = body.outcome;
        return send(200, structuredClone(t));
      }
      return send(405, { error: 'method' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`, requests,
    ticket: (id) => byId.get(id),
    writes: () => requests.filter((q) => q.method !== 'GET'),
    refuse,
    close: () => new Promise((r) => server.close(r)),
  };
}

/**
 * A fake `gh`. `prs` maps a PR number to its JSON (or `{ fail }`); `pr merge`
 * turns it MERGED unless `mergeFails` names it; `update-branch` answers ok
 * unless `updateFails` names it (a conflict) or `updateBroken` does (a 502).
 */
function fakeGh(prs, { mergeFails = [], mergeDoesNotStick = [], mergeLandsButFails = [], updateFails = [], updateBroken = [] } = {}) {
  const calls = [];
  let failures = 0;
  const gh = (args) => {
    calls.push(args);
    const n = Number(args[2]);
    const pr = prs[n];
    if (args[1] === 'merge') {
      // Each failure names a different request id, the way GitHub's do.
      if (mergeFails.includes(n)) return { ok: false, stdout: '', stderr: `GraphQL: Pull request is not mergeable (request ${++failures}A2F)` };
      // GitHub squashed it, then gh failed deleting the branch and exited 1.
      if (mergeLandsButFails.includes(n)) {
        Object.assign(pr, { state: 'MERGED', mergedAt: '2026-11-29T11:30:00Z' });
        return { ok: false, stdout: '', stderr: 'failed to delete remote branch branch-x: HTTP 422' };
      }
      if (!mergeDoesNotStick.includes(n)) Object.assign(pr, { state: 'MERGED', mergedAt: '2026-11-29T11:30:00Z' });
      return { ok: true, stdout: '', stderr: '' };
    }
    if (args[1] === 'update-branch' && updateBroken.includes(n)) return { ok: false, stdout: '', stderr: `HTTP 502: Bad Gateway (request ${++failures}B7)` };
    if (args[1] === 'update-branch') return updateFails.includes(n) ? { ok: false, stdout: '', stderr: `merge conflict between base and head (at ${++failures})` } : { ok: true, stdout: '', stderr: '' };
    // main-moved (WC-292) lists the open PRs against main after each merge.
    if (args[1] === 'list') return { ok: true, stdout: JSON.stringify(Object.values(prs).filter((p) => p.state === 'OPEN').map((p) => ({ number: p.number, headRefName: p.headRefName }))), stderr: '' };
    if (!pr) return { ok: false, stdout: '', stderr: `no pull requests found for ${n}` };
    if (pr.fail) return { ok: false, stdout: '', stderr: pr.fail };
    return { ok: true, stdout: JSON.stringify(pr), stderr: '' };
  };
  return { gh, calls, merges: () => calls.filter((a) => a[1] === 'merge') };
}

/** A fake pre-merge step: exit `status` (0 passes), and every run recorded. */
function fakeStep(status = 0, stdout = 'Database: 1 migration applied and read back.') {
  const runs = [];
  return { runs, runStep: (command, env, timeoutMs) => { runs.push({ command, env, timeoutMs }); return { status, signal: null, error: null, stdout, stderr: '' }; } };
}

/**
 * A fake git for main-moved (WC-292): the checkout is o/r, the fetch works,
 * no branch holds the merge yet, the merge changed `a.txt`, and every branch
 * changes `a.txt` and `b.txt` and still merges cleanly (same-files).
 */
function fakeGit() {
  const calls = [];
  const git = (args) => {
    calls.push(args);
    if (args[0] === 'remote') return { status: 0, stdout: `https://github.com/${REPO}.git\n`, stderr: '' };
    if (args[0] === 'fetch') return { status: 0, stdout: '', stderr: '' };
    if (args[0] === 'merge-base') return { status: 1, stdout: '', stderr: '' };
    if (args[0] === 'diff') return { status: 0, stdout: args[2].includes('...') ? 'a.txt\nb.txt\n' : 'a.txt\n', stderr: '' };
    if (args[0] === 'merge-tree') return { status: 0, stdout: `${'e'.repeat(40)}\n`, stderr: '' };
    return { status: 2, stdout: '', stderr: `unexpected git ${args.join(' ')}` };
  };
  return { git, calls };
}

async function run(argv, fake, gh, step, configOver = {}, git = fakeGit().git) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_RELAY', TRACKER_TOKEN_RELAY: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), gh, git, runStep: step.runStep, nowIso: () => '2026-11-29T11:31:00.000Z',
    config: {
      apiUrl: fake.baseUrl, pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter',
      queueList: '0', operatorId: DANE, operatorName: 'Dane', mergeWords: ['merge', 'ship it'], loopTags: [], githubRepo: REPO,
      preMergeCommand: STEP, ...configOver,
    },
  });
  assert.ok(![...out, ...err].some((l) => l.includes(TOKEN)), 'the token is never printed');
  return { code, out, err };
}

const ticket = (n, status, comments = [], extra = {}) => ({
  id: `WC-${n}`, project: 'wavecenter', name: `Ticket ${n}`, description: '', status, priority: 'normal',
  assignee: status === 'ready to launch' ? DANE : null, type: 'feature', startedBy: 'operator', outcome: null,
  createdAt: `2026-11-${String(n % 28 + 1).padStart(2, '0')}T12:00:00.000Z`, tags: [], comments, ...extra,
});
const at = (minute) => `2026-11-29T10:${String(minute).padStart(2, '0')}:00.000Z`;
const c = (id, body, minute, author = LOOP, parent = null) => ({ id, ticket: 'x', parent, author, body, createdAt: at(minute) });
const prOpened = (id, n, minute = 1) => c(id, `PR opened: https://github.com/${REPO}/pull/${n}\n\n${MACHINE}`, minute);
const pass = (id, minute = 2) => c(id, `REVIEW: PASSED — PASS: looks good\n\n${MACHINE}`, minute);
const word = (id, minute = 3) => c(id, 'merge', minute, DANE);
const happy = (n) => [prOpened(n * 10 + 1, n), pass(n * 10 + 2), word(n * 10 + 3)];
const green = (n, extra = {}) => ({
  number: n, state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', headRefOid: `abcdef${n}1234567890`,
  headRefName: `branch-${n}`, baseRefName: 'main', url: `https://github.com/${REPO}/pull/${n}`,
  statusCheckRollup: [{ __typename: 'CheckRun', name: 'verify', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: at(1) }],
  ...extra,
});
const red = { statusCheckRollup: [{ __typename: 'CheckRun', name: 'verify', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: at(1) }] };

/** The ticket's decision line: its last line that is not the main-moved summary after a merge (WC-292). */
function lineFor(out, id) {
  const lines = out.filter((l) => l.startsWith(`${id}\t`) && l.split('\t')[2] !== 'main-moved');
  assert.ok(lines.length, `no line for ${id} in:\n${out.join('\n')}`);
  const [, status, outcome, detail] = lines.at(-1).split('\t');
  return { status, outcome, detail, line: lines.at(-1), all: lines };
}
const notesOn = (t) => t.comments.filter((x) => x.author === RELAY_SEAT && x.parent == null);
const repliesOn = (t, parent) => t.comments.filter((x) => x.author === RELAY_SEAT && String(x.parent) === String(parent));

test('his word with every gate green: the pre-merge step runs, the PR merges once, the ticket goes Live with How It Ended done; a second pass does nothing', async () => {
  const fake = await fakeTracker([ticket(1, 'ready to launch', happy(1))]);
  const { gh, merges } = fakeGh({ 1: green(1) });
  const step = fakeStep();
  try {
    const r = await run(['relay'], fake, gh, step);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(r.err[0], 'relay: 1 "Ready to launch", 0 "Needs your input" in list 0');
    assert.equal(r.err.at(-1), 'relay done: 1 ticket(s) looked at.');
    const l = lineFor(r.out, 'WC-1');
    assert.equal(l.outcome, 'merged');
    assert.equal(l.detail, 'PR #1 at 2026-11-29T11:30:00Z; ticket -> Live (no "Next slice:" line in the description) "Ticket 1"');

    // The step ran once, before the merge, told the exact commit; the merge is pinned to it.
    assert.equal(step.runs.length, 1);
    assert.deepEqual(step.runs[0].command, STEP);
    assert.deepEqual(step.runs[0].env, { LOOP_PR_NUMBER: '1', LOOP_PR_URL: `https://github.com/${REPO}/pull/1`, LOOP_HEAD_SHA: 'abcdef11234567890', LOOP_BASE_BRANCH: 'main', LOOP_TICKET_ID: 'WC-1' });
    assert.deepEqual(merges(), [['pr', 'merge', '1', '--repo', REPO, '--squash', '--delete-branch', '--match-head-commit', 'abcdef11234567890']]);

    const t = fake.ticket('WC-1');
    assert.equal(t.status, 'live');
    assert.equal(t.assignee, null);
    assert.equal(t.outcome, 'done');
    const [marker] = repliesOn(t, 13);
    assert.match(marker.body, /^\[merge-on-comment\] merged PR #1 at 2026-11-29T11:30:00Z — 2026-11-29T11:31:00\.000Z\n\n\[machine\]/);
    const [note] = notesOn(t);
    assert.match(note.body, /^Merged: PR #1 \(https:\/\/github\.com\/o\/r\/pull\/1\) squash-merged into main at Nov 29, 2026, 4:30 AM MST, on your comment 13\./);
    assert.match(note.body, /Before the merge GitHub read it as open, 1 check\(s\) green, no conflicts, at commit abcdef112345, and the merge was pinned to that commit; the merge asked GitHub to delete the branch\./);
    assert.doesNotMatch(note.body, /up to date at merge time|has been deleted/, 'only what was observed');
    assert.match(note.body, /This ticket is now Live/);
    assert.match(note.body, /pre-merge step \(`node \.\.\/scripts\/pre_merge\.mjs`\) passed first\. Its last lines of output:\n```\nDatabase: 1 migration applied and read back\.\n```/);

    const writes = fake.writes().length;
    const again = await run(['relay'], fake, gh, step);
    assert.equal(again.code, 0, again.err.join('\n'));
    assert.deepEqual(again.out, [], 'a Live ticket is not in the open list');
    assert.equal(merges().length, 1, 'merged once');
    assert.equal(step.runs.length, 1);
    assert.equal(fake.writes().length, writes, 'the second pass wrote nothing');
  } finally { await fake.close(); }
});

test('a merge tells the other open tickets that main moved (WC-292): one MAIN MOVED note each, read back, never on a ticket of his', async () => {
  const fake = await fakeTracker([
    ticket(1, 'ready to launch', happy(1)),
    ticket(91, 'in review', [prOpened(911, 91)]),
    ticket(92, 'ready to launch', [prOpened(921, 92)]),
  ]);
  const { gh } = fakeGh({
    1: green(1, { mergeCommit: { oid: 'f'.repeat(40) } }),
    91: green(91),
    92: green(92),
  });
  const { git, calls } = fakeGit();
  const step = fakeStep();
  try {
    const r = await run(['relay'], fake, gh, step, {}, git);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-1').outcome, 'merged');
    const at1 = r.out.findIndex((l) => l.startsWith('WC-1\t') && l.includes('\tmerged\t'));
    // Each told ticket's line, indented, then the merged ticket's main-moved summary: the old relay's log shape.
    assert.equal(r.out[at1 + 1], '  main-moved\tWC-91\tin review\tPR #91\ttold: same-files (a.txt)\tTicket 91');
    assert.match(r.out[at1 + 2], /^WC-1\tready to launch\tmain-moved\t1 in-flight ticket\(s\) told that PR #1 moved main "Ticket 1"$/);
    const [note] = notesOn(fake.ticket('WC-91'));
    assert.match(note.body, /^MAIN MOVED: PR #1 -> PR #91 — same-files\n/);
    assert.equal(notesOn(fake.ticket('WC-92')).length, 0, 'Ready to launch is his, and gets no note');
    assert.ok(calls.some((a) => a[0] === 'merge-tree'), 'the in-memory merge ran');
  } finally { await fake.close(); }
});

test('a spent word never acts again; a merged ticket the move missed is finished by a later pass', async () => {
  const fake = await fakeTracker([ticket(2, 'ready to launch', happy(2))], { refuse: { move: true } });
  const { gh, merges } = fakeGh({ 2: green(2) });
  const step = fakeStep();
  try {
    const r = await run(['relay'], fake, gh, step);
    assert.equal(r.code, 1, 'the move did not stick');
    assert.equal(lineFor(r.out, 'WC-2').detail, 'PR #2 at 2026-11-29T11:30:00Z; ticket -> Live (MOVE FAILED, see below) (no "Next slice:" line in the description) "Ticket 2"');
    assert.ok(r.err.some((l) => /WC-2: PR #2 MERGED but the ticket did NOT move to Live \(the tracker answered HTTP 500: move refused\) — the next pass finishes the move/.test(l)), r.err.join('\n'));
    assert.equal(fake.ticket('WC-2').outcome, null, 'How It Ended waits for the move');

    // Still refused: the word is spent, so its merged PR is all that is left, and the move is tried again.
    const again = await run(['relay'], fake, gh, step);
    assert.equal(again.code, 1);
    assert.equal(lineFor(again.out, 'WC-2').outcome, 'unchecked');
    // The tracker takes the move now: Live, done, recorded.
    delete fake.refuse.move;
    const healed = await run(['relay'], fake, gh, step);
    assert.equal(healed.code, 0, healed.err.join('\n'));
    // Its own merge is recorded here, so only the move is finished: never "merged elsewhere".
    assert.equal(lineFor(healed.out, 'WC-2').outcome, 'finished');
    assert.match(lineFor(healed.out, 'WC-2').detail, /^PR #2's merge was already recorded \(comment \d+\) and only the move was left; ticket -> Live \(verified\), no new note/);
    assert.equal(fake.ticket('WC-2').status, 'live');
    assert.equal(fake.ticket('WC-2').outcome, 'done');
    const notes = notesOn(fake.ticket('WC-2'));
    assert.equal(notes.length, 1, 'the merge note from the first pass, and nothing after it');
    assert.match(notes[0].body, /^Merged: PR #2 \(.*\) squash-merged into main .* on your comment 23\./);
    assert.ok(!notes.some((n) => /Merged elsewhere/.test(n.body)));
    assert.equal(merges().length, 1, 'never merged twice');
    assert.equal(step.runs.length, 1, 'the pre-merge step never runs twice');
  } finally { await fake.close(); }
});

test('a failed pre-merge step merges nothing and writes one refusal; the next pass is quiet; once it passes, his same word merges', async () => {
  const fake = await fakeTracker([ticket(3, 'ready to launch', happy(3))]);
  const { gh, merges } = fakeGh({ 3: green(3) });
  const failing = fakeStep(1, 'Database: migration 20261129_x.sql failed: relation exists\nPR #3 was NOT merged.');
  try {
    const why = "the project's pre-merge step (`node ../scripts/pre_merge.mjs`) exited 1";
    const r = await run(['relay'], fake, gh, failing);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.match(lineFor(r.out, 'WC-3').detail, new RegExp(`^${why.replace(/[().`]/g, '\\$&')} — explained in comment \\d+, marker verified "Ticket 3"$`));
    assert.equal(lineFor(r.out, 'WC-3').outcome, 'refused');
    assert.deepEqual(merges(), [], 'nothing merged');
    const t = fake.ticket('WC-3');
    assert.equal(t.status, 'ready to launch');
    assert.equal(notesOn(t).length, 1);
    assert.match(notesOn(t)[0].body, /^Merge refused: the project's pre-merge step .* exited 1\.\n\nWaveCenter runs its own step before every merge/);
    assert.match(notesOn(t)[0].body, /Its last lines of output:\n```\nDatabase: migration 20261129_x\.sql failed: relation exists\nPR #3 was NOT merged\.\n```/);
    assert.match(notesOn(t)[0].body, /Your merge command \(comment 33\) still stands/);
    assert.match(repliesOn(t, 33)[0].body, /^\[merge-on-comment\] refused: the project's pre-merge step/);

    const quiet = await run(['relay'], fake, gh, failing);
    assert.equal(lineFor(quiet.out, 'WC-3').outcome, 'refused-quiet');
    assert.equal(notesOn(fake.ticket('WC-3')).length, 1, 'said once');
    assert.equal(failing.runs.length, 2, 'the step is tried again each pass');

    const ok = await run(['relay'], fake, gh, fakeStep());
    assert.equal(lineFor(ok.out, 'WC-3').outcome, 'merged');
    assert.equal(merges().length, 1);
    assert.equal(fake.ticket('WC-3').outcome, 'done');
  } finally { await fake.close(); }
});

test("each gate's refusal is written once across two passes, and nothing merges", async () => {
  const tickets = [
    ticket(10, 'ready to launch', [prOpened(101, 10), word(103)]), // no PASS
    ticket(11, 'ready to launch', [prOpened(111, 11), word(113, 1), pass(112, 2)]), // word older than the PASS
    ticket(12, 'ready to launch', [pass(122), word(123)]), // no PR recorded
    ticket(13, 'ready to launch', happy(13)), // red checks
    ticket(14, 'ready to launch', happy(14)), // draft
    ticket(15, 'ready to launch', happy(15)), // closed
    ticket(16, 'ready to launch', happy(16)), // conflict
    ticket(17, 'ready to launch', happy(17)), // the merge command fails
    ticket(18, 'ready to launch', happy(18)), // behind, and the catch-up fails: a conflict
  ];
  const fake = await fakeTracker(tickets);
  const { gh, merges } = fakeGh({
    10: green(10), 11: green(11), 13: green(13, red), 14: green(14, { isDraft: true }), 15: green(15, { state: 'CLOSED' }),
    16: green(16, { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }), 17: green(17), 18: green(18, { mergeStateStatus: 'BEHIND' }),
  }, { mergeFails: [17], updateFails: [18] });
  const step = fakeStep();
  try {
    const first = await run(['relay'], fake, gh, step);
    assert.equal(first.code, 0, first.err.join('\n'));
    const want = {
      'WC-10': 'no review verdict on this ticket — loop-review has not passed it',
      'WC-11': 'the merge command predates the current review verdict — it authorized an earlier round',
      'WC-12': 'no "PR opened:" comment on this ticket — nothing to merge',
      'WC-13': 'checks are red: verify (FAILURE)',
      'WC-14': 'the PR is still a draft',
      'WC-15': 'the PR is CLOSED, not open',
      'WC-16': 'GitHub reports this branch as CONFLICTING',
      'WC-17': 'the merge command itself failed — explained',
      'WC-18': 'the branch could not be caught up with main — explained',
    };
    for (const [id, why] of Object.entries(want)) {
      const l = lineFor(first.out, id);
      assert.equal(l.outcome, 'refused', l.line);
      assert.ok(l.detail.startsWith(why), l.line);
      assert.match(l.detail, /explained in comment \d+, marker verified/);
      assert.equal(notesOn(fake.ticket(id)).length, 1, id);
      assert.equal(fake.ticket(id).status, 'ready to launch', id);
    }
    assert.match(notesOn(fake.ticket('WC-16'))[0].body, /a script never resolves a conflict.*WC-306/s);
    // What GitHub said goes in the note, never in the once-only reason.
    assert.match(notesOn(fake.ticket('WC-17'))[0].body, /It said:\n```\nGraphQL: Pull request is not mergeable \(request \d+A2F\)\n```/);
    assert.match(notesOn(fake.ticket('WC-17'))[0].body, /pre-merge step \(`node \.\.\/scripts\/pre_merge\.mjs`\) had ALREADY run and passed before the merge failed, so the live site's database and emails may now be ahead of main/);
    assert.match(notesOn(fake.ticket('WC-18'))[0].body, /GitHub said:\n```\nmerge conflict between base and head \(at \d+\)\n```/);

    const second = await run(['relay'], fake, gh, step);
    assert.equal(second.code, 0, second.err.join('\n'));
    for (const id of Object.keys(want)) {
      assert.equal(lineFor(second.out, id).outcome, 'refused-quiet', lineFor(second.out, id).line);
      assert.equal(notesOn(fake.ticket(id)).length, 1, `${id}: written once`);
      assert.equal(fake.ticket(id).comments.filter((x) => x.parent != null).length, 1, `${id}: one marker`);
    }
    assert.deepEqual(merges().map((a) => a[2]), ['17', '17'], 'only the PR whose gates all held was tried, and its failure merged nothing');
    // gh's words differed between the passes (another request id) and the refusal still stayed quiet.
    assert.ok(!second.out.some((l) => l.includes('request ')), second.out.join('\n'));
  } finally { await fake.close(); }
});

test('a PR behind main is caught up through GitHub, and the next pass decides', async () => {
  const fake = await fakeTracker([ticket(19, 'ready to launch', happy(19))]);
  const { gh, calls, merges } = fakeGh({ 19: green(19, { mergeStateStatus: 'BEHIND' }) });
  try {
    const r = await run(['relay'], fake, gh, fakeStep());
    assert.equal(r.code, 0);
    assert.deepEqual([lineFor(r.out, 'WC-19').outcome, lineFor(r.out, 'WC-19').detail], ['caught-up', 'PR #19 was behind main; caught up, its checks re-run, the next pass decides "Ticket 19"']);
    assert.ok(calls.some((a) => a.join(' ') === `pr update-branch 19 --repo ${REPO}`));
    assert.deepEqual(merges(), []);
    assert.deepEqual(fake.writes(), [], 'nothing written on the ticket');
  } finally { await fake.close(); }
});

test('a Ready to launch ticket whose own PR merged under another ticket (the WC-243 case) goes Live, done, with one note; left alone when open, unreadable or an earlier round', async () => {
  const record = (id, n, minute) => c(id, `Merged: PR #${n} (https://github.com/${REPO}/pull/${n}) was merged.\n\n${MACHINE}`, minute);
  const tickets = [
    ticket(43, 'ready to launch', [prOpened(431, 214), pass(432)]), // merged under WC-242's word
    ticket(44, 'ready to launch', [prOpened(441, 44), pass(442)]), // open
    ticket(45, 'ready to launch', [prOpened(451, 45), pass(452)]), // GitHub unreadable
    ticket(46, 'ready to launch', [prOpened(461, 46, 1), record(462, 46, 2), pass(463, 4)]), // earlier round
    ticket(47, 'ready to launch', [prOpened(471, 47), pass(472)], { description: 'Next slice: WC-999 the rest' }),
  ];
  const fake = await fakeTracker(tickets);
  const merged = (n) => green(n, { state: 'MERGED', mergedAt: '2026-11-26T18:00:00Z' });
  const { gh, merges } = fakeGh({ 214: merged(214), 44: green(44), 45: { fail: 'HTTP 502' }, 46: merged(46), 47: merged(47) });
  try {
    const r = await run(['relay'], fake, gh, fakeStep());
    assert.equal(r.code, 1, 'WC-45 could not be read');
    assert.deepEqual([lineFor(r.out, 'WC-43').outcome, lineFor(r.out, 'WC-43').detail],
      ['merged-elsewhere', 'PR #214 merged at 2026-11-26T18:00:00Z with no merge word here; ticket -> Live (verified) (no "Next slice:" line in the description) "Ticket 43"']);
    const t = fake.ticket('WC-43');
    assert.equal(t.status, 'live');
    assert.equal(t.outcome, 'done');
    assert.equal(notesOn(t).length, 1);
    assert.match(notesOn(t)[0].body, /^Merged elsewhere: PR #214 \(https:\/\/github\.com\/o\/r\/pull\/214\), this ticket's own pull request, was merged into main at Nov 26, 2026, 11:00 AM MST, with no merge word from Dane on this ticket/);

    assert.equal(lineFor(r.out, 'WC-44').outcome, 'nothing');
    assert.equal(lineFor(r.out, 'WC-45').outcome, 'unchecked');
    assert.equal(lineFor(r.out, 'WC-46').outcome, 'nothing');
    for (const id of ['WC-44', 'WC-45', 'WC-46']) {
      assert.equal(fake.ticket(id).status, 'ready to launch', id);
      assert.equal(notesOn(fake.ticket(id)).length, 0, id);
    }
    // A next slice left: back to Queued, and not ended.
    assert.equal(fake.ticket('WC-47').status, 'queued');
    assert.equal(fake.ticket('WC-47').outcome, null);
    assert.match(notesOn(fake.ticket('WC-47'))[0].body, /goes back to Queued for the next build pass/);
    assert.deepEqual(merges(), [], 'nothing is merged for an already-merged PR');

    const again = await run(['relay'], fake, gh, fakeStep());
    assert.ok(!again.out.some((l) => /^WC-4[37]\t/.test(l)), 'finished tickets are not looked at again');
    assert.equal(notesOn(fake.ticket('WC-43')).length, 1);
  } finally { await fake.close(); }
});

test('his word on a PR that is already merged: moved Live, done, recorded, and his word spent', async () => {
  const fake = await fakeTracker([ticket(50, 'ready to launch', happy(50))]);
  const { gh, merges } = fakeGh({ 50: green(50, { state: 'MERGED', mergedAt: '2026-11-29T10:30:00Z' }) });
  try {
    const r = await run(['relay'], fake, gh, fakeStep());
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-50').detail, `PR #50 merged at 2026-11-29T10:30:00Z; ticket -> Live (verified); recorded on Dane's comment 503 (no "Next slice:" line in the description) "Ticket 50"`);
    assert.equal(lineFor(r.out, 'WC-50').outcome, 'already-merged');
    const t = fake.ticket('WC-50');
    assert.equal(t.outcome, 'done');
    assert.match(repliesOn(t, 503)[0].body, /^\[merge-on-comment\] merged PR #50 at 2026-11-29T10:30:00Z — /);
    assert.deepEqual(merges(), []);
  } finally { await fake.close(); }
});

test('a write that does not stick exits 1 naming it', async () => {
  // How It Ended reads back as unset.
  const fake = await fakeTracker([ticket(60, 'ready to launch', happy(60))], { refuse: { outcomeSticks: true } });
  const { gh } = fakeGh({ 60: green(60) });
  try {
    const r = await run(['relay'], fake, gh, fakeStep());
    assert.equal(r.code, 1);
    assert.equal(lineFor(r.out, 'WC-60').outcome, 'merged');
    assert.ok(r.err.some((l) => /WC-60: Live, but How It Ended was not saved as done: NOT saved: WC-60's How It Ended reads back as none, not done\./.test(l)), r.err.join('\n'));
  } finally { await fake.close(); }

  // The marker cannot be written: the merge still stands, and the line says the next pass may see the word again.
  const noReply = await fakeTracker([ticket(61, 'ready to launch', happy(61))], { refuse: { reply: true } });
  const two = fakeGh({ 61: green(61) });
  try {
    const r = await run(['relay'], noReply, two.gh, fakeStep());
    assert.equal(r.code, 1);
    assert.ok(r.err.some((l) => /WC-61 comment 613: acted on the merge command \(merged PR #61 at .*\) but could NOT write the marker/.test(l)), r.err.join('\n'));
  } finally { await noReply.close(); }

  // `gh pr merge` exits 0 but the PR does not read back MERGED: nothing recorded.
  const unseen = await fakeTracker([ticket(62, 'ready to launch', happy(62))]);
  const three = fakeGh({ 62: green(62) }, { mergeDoesNotStick: [62] });
  try {
    const r = await run(['relay'], unseen, three.gh, fakeStep());
    assert.equal(r.code, 1);
    assert.deepEqual([lineFor(r.out, 'WC-62').outcome, lineFor(r.out, 'WC-62').detail], ['unchecked', 'PR #62 merge not observed "Ticket 62"']);
    assert.deepEqual(unseen.writes(), []);
  } finally { await unseen.close(); }
});

test('the ticket moved out of Ready to launch just before the merge: left where it is, nothing merged', async () => {
  const fake = await fakeTracker([ticket(70, 'ready to launch', happy(70))]);
  const { gh, merges } = fakeGh({ 70: green(70) });
  // Dane moves it while GitHub is being read.
  const moving = (args) => { if (args[1] === 'view') fake.ticket('WC-70').status = 'rework'; return gh(args); };
  try {
    const r = await run(['relay'], fake, moving, fakeStep());
    assert.equal(r.code, 0);
    assert.equal(lineFor(r.out, 'WC-70').outcome, 'skip');
    assert.deepEqual(merges(), []);
  } finally { await fake.close(); }
});

test('the pieces: merge arguments, what the step is told, and how its end is read', () => {
  assert.deepEqual(squashMergeArgs({ number: 5, repo: REPO, headSha: 'abc' }), ['pr', 'merge', '5', '--repo', REPO, '--squash', '--delete-branch', '--match-head-commit', 'abc']);
  assert.deepEqual(squashMergeArgs({ number: 5, repo: REPO }), ['pr', 'merge', '5', '--repo', REPO, '--squash', '--delete-branch']);
  assert.ok(!squashMergeArgs({ number: 5, repo: REPO, headSha: 'abc' }).includes('--admin'));
  assert.deepEqual(stepEnvironment({ prNumber: 7, prUrl: null, headSha: 'abc', ticketId: 'WC-7' }),
    { LOOP_PR_NUMBER: '7', LOOP_PR_URL: '', LOOP_HEAD_SHA: 'abc', LOOP_BASE_BRANCH: '', LOOP_TICKET_ID: 'WC-7' });
  assert.deepEqual(readStepResult(STEP, { status: 0, stdout: 'a\n\nb  \r\n' }), { ok: true, tail: 'a\nb' });
  assert.equal(readStepResult(STEP, { status: null, error: Object.assign(new Error('t'), { code: 'ETIMEDOUT' }) }, 600_000).why, "the project's pre-merge step (`node ../scripts/pre_merge.mjs`) timed out after 600 seconds");
  assert.equal(readStepResult(STEP, { status: null, error: Object.assign(new Error('x'), { code: 'ENOENT' }) }).why, "the project's pre-merge step (`node ../scripts/pre_merge.mjs`) could not be started (ENOENT)");
  assert.doesNotMatch(readStepResult(STEP, { status: null, error: Object.assign(new Error('x'), { code: 'ENOENT' }) }).detail, /did run/);
  assert.equal(readStepResult(STEP, { status: null, signal: 'SIGKILL' }).why, "the project's pre-merge step (`node ../scripts/pre_merge.mjs`) was stopped by SIGKILL");
  assert.match(readStepResult(STEP, { status: 3, stdout: 'x' }).detail, /did run/);
  // Ten lines with something on them, from the bottom; long output cut and said so.
  assert.equal(lastLines(Array.from({ length: 14 }, (_, i) => `line ${i}`).join('\n\n')), Array.from({ length: 10 }, (_, i) => `line ${i + 4}`).join('\n'));
  const long = lastLines('y'.repeat(4000));
  assert.ok(long.startsWith('(earlier output cut)\n') && long.endsWith('y'.repeat(1500)) && long.length === '(earlier output cut)\n'.length + 1500);
});

test("the pre-merge step's folder finds the configured step file", async () => {
  const { PRE_MERGE_CWD } = await import('./relay.mjs');
  const { existsSync, readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const config = JSON.parse(readFileSync(new URL('../../spirality.project.json', import.meta.url), 'utf8'));
  const [, script] = config.preMergeCommand;
  assert.ok(existsSync(resolve(PRE_MERGE_CWD, script)), `${script} from ${PRE_MERGE_CWD}`);
});

test('relay refuses any argument but --dry-run, before the tracker is touched', async () => {
  const fake = await fakeTracker([ticket(80, 'ready to launch', happy(80))]);
  const { gh, calls } = fakeGh({ 80: green(80) });
  const step = fakeStep();
  try {
    for (const bad of ['--dryrun', '--dry_run', '-n', '--help', 'dry-run']) {
      const r = await run(['relay', bad], fake, gh, step);
      assert.equal(r.code, 2, bad);
      assert.match(r.err[0], new RegExp(`^relay: ${JSON.stringify(bad).replace(/[-]/g, '\\$&')} is not an option of relay; the only one is --dry-run`), r.err.join('\n'));
      assert.deepEqual(r.out, []);
    }
    const both = await run(['relay', '--dry-run', '--force'], fake, gh, step);
    assert.equal(both.code, 2, 'a real option beside an unknown one is still refused');
    assert.deepEqual(fake.requests, [], 'the tracker was never asked anything');
    assert.deepEqual(calls, [], 'GitHub was never asked anything');
    assert.equal(step.runs.length, 0);
  } finally { await fake.close(); }
});

test('the ticket moves while the pre-merge step runs: nothing merges, and one note says the step already ran', async () => {
  const fake = await fakeTracker([ticket(81, 'ready to launch', happy(81)), ticket(82, 'ready to launch', happy(82))]);
  const { gh, merges } = fakeGh({ 81: green(81), 82: green(82) });
  const runs = [];
  // Dane moves WC-81 to Rework, and marks WC-82's word spent by another hand, during the step.
  const runStep = (command, env) => {
    runs.push(env.LOOP_TICKET_ID);
    if (env.LOOP_TICKET_ID === 'WC-81') fake.ticket('WC-81').status = 'rework';
    if (env.LOOP_TICKET_ID === 'WC-82') {
      fake.ticket('WC-82').comments.push({ id: 8299, ticket: 'WC-82', parent: 823, author: LOOP, body: `[merge-on-comment] merged PR #82 at 2026-11-29T11:00:00Z — 2026-11-29T11:00:00Z\n\n${MACHINE}`, createdAt: at(50) });
    }
    return { status: 0, signal: null, error: null, stdout: 'ok', stderr: '' };
  };
  try {
    const r = await run(['relay'], fake, gh, { runStep });
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.deepEqual(runs, ['WC-81', 'WC-82']);
    assert.deepEqual(merges(), [], 'nothing merged');
    const l81 = lineFor(r.out, 'WC-81');
    assert.equal(l81.all.length, 1, 'one line per ticket');
    assert.equal(l81.outcome, 'skip');
    assert.match(l81.detail, /^it moved to "rework" while the pre-merge step ran — nothing merged; the step already ran, said in comment \d+/);
    assert.equal(fake.ticket('WC-81').status, 'rework', 'his move stands');
    const [note] = notesOn(fake.ticket('WC-81'));
    assert.match(note.body, /^Not merged: it moved to "rework" while the pre-merge step ran, so PR #81 was left unmerged/);
    assert.match(note.body, /had already run and passed for commit abcdef811234, so the live site's database and emails may now be ahead of main/);
    assert.equal(lineFor(r.out, 'WC-82').outcome, 'skip');
    assert.match(lineFor(r.out, 'WC-82').detail, /^Dane's merge command no longer stands after the pre-merge step/);
    assert.equal(fake.ticket('WC-82').status, 'ready to launch');
  } finally { await fake.close(); }
});

test('the ticket cannot be re-read after the pre-merge step: nothing merges, exit 1', async () => {
  const fake = await fakeTracker([ticket(83, 'ready to launch', happy(83))]);
  const { gh, merges } = fakeGh({ 83: green(83) });
  const runStep = () => { fake.refuse.get = true; return { status: 0, signal: null, error: null, stdout: '', stderr: '' }; };
  try {
    const r = await run(['relay'], fake, gh, { runStep });
    assert.equal(r.code, 1);
    assert.equal(lineFor(r.out, 'WC-83').outcome, 'unchecked');
    assert.ok(r.err.some((l) => /WC-83: the pre-merge step passed, but the ticket could not be re-read before the merge .* NOT merged\. The project's pre-merge step/.test(l)), r.err.join('\n'));
    assert.deepEqual(merges(), []);
  } finally { await fake.close(); }
});

test('a preMergeCommand that is not a list of words is refused as a misconfiguration, never skipped', async () => {
  for (const bad of ['node ../scripts/pre_merge.mjs', [], [''], { run: 'x' }]) {
    const fake = await fakeTracker([ticket(84, 'ready to launch', happy(84))]);
    const { gh, merges } = fakeGh({ 84: green(84) });
    const step = fakeStep();
    try {
      const r = await run(['relay'], fake, gh, step, { preMergeCommand: bad });
      assert.equal(r.code, 0, r.err.join('\n'));
      assert.equal(lineFor(r.out, 'WC-84').outcome, 'refused', JSON.stringify(bad));
      assert.match(lineFor(r.out, 'WC-84').detail, /^the project's pre-merge step is misconfigured/);
      assert.deepEqual(merges(), [], 'nothing merged');
      assert.equal(step.runs.length, 0);
      const dry = await run(['relay', '--dry-run'], fake, gh, step, { preMergeCommand: bad });
      assert.equal(lineFor(dry.out, 'WC-84').outcome, 'refused-quiet');
    } finally { await fake.close(); }
  }
  // No step configured at all: merges with no step, as before.
  const fake = await fakeTracker([ticket(85, 'ready to launch', happy(85))]);
  const { gh, merges } = fakeGh({ 85: green(85) });
  try {
    const r = await run(['relay'], fake, gh, fakeStep(), { preMergeCommand: null });
    assert.equal(lineFor(r.out, 'WC-85').outcome, 'merged');
    // Still pinned to the commit whose checks were read.
    assert.deepEqual(merges(), [['pr', 'merge', '85', '--repo', REPO, '--squash', '--delete-branch', '--match-head-commit', 'abcdef851234567890']]);
  } finally { await fake.close(); }
});

test('the merged line names a note that failed to post', async () => {
  const fake = await fakeTracker([ticket(86, 'ready to launch', happy(86))], { refuse: { comment: true } });
  const { gh } = fakeGh({ 86: green(86) });
  try {
    const r = await run(['relay'], fake, gh, fakeStep());
    assert.equal(r.code, 1);
    assert.equal(lineFor(r.out, 'WC-86').detail, 'PR #86 at 2026-11-29T11:30:00Z; ticket -> Live (note FAILED, see below) (no "Next slice:" line in the description) "Ticket 86"');
  } finally { await fake.close(); }
});

test('a merge whose note AND move failed is finished from its marker alone, never as "merged elsewhere"', async () => {
  const fake = await fakeTracker([ticket(87, 'ready to launch', happy(87))], { refuse: { move: true, comment: true } });
  const { gh, merges } = fakeGh({ 87: green(87) });
  try {
    const r = await run(['relay'], fake, gh, fakeStep());
    assert.equal(r.code, 1);
    assert.equal(notesOn(fake.ticket('WC-87')).length, 0, 'the note did not post');
    assert.equal(repliesOn(fake.ticket('WC-87'), 873).length, 1, 'the marker did');
    delete fake.refuse.move;
    delete fake.refuse.comment;
    const dry = await run(['relay', '--dry-run'], fake, gh, fakeStep());
    assert.equal(lineFor(dry.out, 'WC-87').outcome, 'would-finish-merged');
    assert.match(lineFor(dry.out, 'WC-87').detail, /its merge is already recorded in comment \d+; no new note/);
    const healed = await run(['relay'], fake, gh, fakeStep());
    assert.equal(healed.code, 0, healed.err.join('\n'));
    assert.equal(lineFor(healed.out, 'WC-87').outcome, 'finished');
    assert.equal(fake.ticket('WC-87').status, 'live');
    assert.equal(fake.ticket('WC-87').outcome, 'done');
    assert.equal(notesOn(fake.ticket('WC-87')).length, 0, 'no "merged elsewhere" note');
    assert.equal(merges().length, 1);
  } finally { await fake.close(); }
});

test('a failed catch-up that GitHub does not call a conflict is unchecked: exit 1, nothing written, his word untouched', async () => {
  const fake = await fakeTracker([ticket(88, 'ready to launch', happy(88))]);
  const { gh, merges } = fakeGh({ 88: green(88, { mergeStateStatus: 'BEHIND' }) }, { updateBroken: [88] });
  const step = fakeStep();
  try {
    for (let i = 0; i < 2; i += 1) {
      const r = await run(['relay'], fake, gh, step);
      assert.equal(r.code, 1);
      assert.deepEqual([lineFor(r.out, 'WC-88').outcome, lineFor(r.out, 'WC-88').detail],
        ['unchecked', 'PR #88 could not be caught up with main, and GitHub did not say it conflicts "Ticket 88"']);
      assert.ok(r.err.some((l) => /WC-88: PR #88 is behind main and `gh pr update-branch` failed without naming a conflict \(HTTP 502: Bad Gateway/.test(l)), r.err.join('\n'));
    }
    assert.deepEqual(fake.writes(), [], 'no note, no marker: nothing reaches Dane');
    assert.deepEqual(merges(), []);
    assert.equal(step.runs.length, 0);
  } finally { await fake.close(); }
});

test('a PR aimed at a branch other than main is refused before the step, merged or not', async () => {
  const fake = await fakeTracker([
    ticket(89, 'ready to launch', happy(89)), // open, stacked on another branch, his word
    ticket(90, 'ready to launch', happy(90)), // already merged into the other branch, his word
    ticket(91, 'ready to launch', [prOpened(911, 91), pass(912)]), // merged into the other branch, no word
  ]);
  const stacked = { baseRefName: 'wc-relay-dry-run' };
  const { gh, merges } = fakeGh({
    89: green(89, stacked), 90: green(90, { ...stacked, state: 'MERGED', mergedAt: '2026-11-29T10:30:00Z' }), 91: green(91, { ...stacked, state: 'MERGED', mergedAt: '2026-11-29T10:30:00Z' }),
  });
  const step = fakeStep();
  try {
    const dry = await run(['relay', '--dry-run'], fake, gh, step);
    assert.equal(lineFor(dry.out, 'WC-89').outcome, 'would-refuse');
    const r = await run(['relay'], fake, gh, step);
    assert.equal(r.code, 0, r.err.join('\n'));
    for (const id of ['WC-89', 'WC-90']) {
      const l = lineFor(r.out, id);
      assert.equal(l.outcome, 'refused', l.line);
      assert.ok(l.detail.startsWith('the PR targets "wc-relay-dry-run", not main — explained'), l.line);
      assert.match(notesOn(fake.ticket(id))[0].body, /This lane merges only into main/);
      assert.equal(fake.ticket(id).status, 'ready to launch');
    }
    assert.equal(lineFor(r.out, 'WC-91').outcome, 'nothing');
    assert.match(lineFor(r.out, 'WC-91').detail, /^PR #91 merged into "wc-relay-dry-run", not main, so its work is not live/);
    assert.equal(fake.ticket('WC-91').status, 'ready to launch');
    assert.equal(step.runs.length, 0, 'the pre-merge step never ran');
    assert.deepEqual(merges(), []);
    const again = await run(['relay'], fake, gh, step);
    assert.equal(lineFor(again.out, 'WC-89').outcome, 'refused-quiet');
    assert.equal(notesOn(fake.ticket('WC-89')).length, 1);
  } finally { await fake.close(); }
});

test('a newer merge word written while the step runs: nothing merges this pass, the note says so plainly, and the next pass merges on it', async () => {
  const fake = await fakeTracker([ticket(92, 'ready to launch', happy(92))]);
  const { gh, merges } = fakeGh({ 92: green(92) });
  let first = true;
  const runStep = () => {
    if (first) fake.ticket('WC-92').comments.push(c(924, 'merge', 40, DANE));
    first = false;
    return { status: 0, signal: null, error: null, stdout: '', stderr: '' };
  };
  try {
    const r = await run(['relay'], fake, gh, { runStep });
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-92').outcome, 'skip');
    assert.match(notesOn(fake.ticket('WC-92'))[0].body, /^Not merged: Dane wrote a newer merge command \(comment 924\) while the pre-merge step ran; the next pass decides on that one/);
    assert.doesNotMatch(notesOn(fake.ticket('WC-92'))[0].body, /no longer stands/);
    assert.deepEqual(merges(), []);
    const next = await run(['relay'], fake, gh, { runStep });
    assert.equal(lineFor(next.out, 'WC-92').outcome, 'merged');
    assert.match(repliesOn(fake.ticket('WC-92'), 924)[0].body, /^\[merge-on-comment\] merged PR #92/);
  } finally { await fake.close(); }
});

test('gh pr merge exits 1 after a squash that landed: the PR is read back, recorded as merged, Live and done, never refused', async () => {
  const fake = await fakeTracker([ticket(93, 'ready to launch', happy(93))]);
  const { gh, merges } = fakeGh({ 93: green(93) }, { mergeLandsButFails: [93] });
  try {
    const r = await run(['relay'], fake, gh, fakeStep());
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-93').outcome, 'merged');
    const t = fake.ticket('WC-93');
    assert.equal(t.status, 'live');
    assert.equal(t.outcome, 'done');
    const notes = notesOn(t);
    assert.equal(notes.length, 1);
    assert.match(notes[0].body, /^Merged: PR #93/);
    assert.match(notes[0].body, /`gh pr merge` itself reported a failure, but GitHub reads the PR as merged.*failed to delete remote branch/s);
    assert.ok(!notes.some((n) => /refused/i.test(n.body)), 'never "Merge refused"');
    assert.match(repliesOn(t, 933)[0].body, /^\[merge-on-comment\] merged PR #93 /);
    assert.equal(merges().length, 1);
  } finally { await fake.close(); }

  // gh fails AND the PR cannot be read back: nothing written, his word untouched, exit 1.
  const blind = await fakeTracker([ticket(94, 'ready to launch', happy(94))]);
  const two = fakeGh({ 94: green(94) }, { mergeFails: [94] });
  const viewOnceThenFail = (args) => {
    if (args[1] === 'view' && two.merges().length) return { ok: false, stdout: '', stderr: 'HTTP 502' };
    return two.gh(args);
  };
  try {
    const r = await run(['relay'], blind, viewOnceThenFail, fakeStep());
    assert.equal(r.code, 1);
    assert.deepEqual([lineFor(r.out, 'WC-94').outcome, lineFor(r.out, 'WC-94').detail], ['unchecked', 'PR #94: the merge command failed and the PR could not be read back "Ticket 94"']);
    assert.ok(r.err.some((l) => /WC-94: `gh pr merge` failed for PR #94 .* could not be read back, so whether it merged is unknown — nothing written.*pre-merge step had already run/.test(l)), r.err.join('\n'));
    assert.deepEqual(blind.writes(), []);
  } finally { await blind.close(); }
});

test('two merge words: both are spent by the merge, so the next round is not refused and its hand-merged PR goes Live', async () => {
  const fake = await fakeTracker([ticket(95, 'ready to launch', [prOpened(951, 95), pass(952), word(953, 3), word(954, 4)])]);
  const prs = { 95: green(95), 96: green(96, { state: 'MERGED', mergedAt: '2026-11-29T12:30:00Z' }) };
  const { gh, merges } = fakeGh(prs);
  try {
    const r = await run(['relay'], fake, gh, fakeStep());
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-95').outcome, 'merged');
    const t = fake.ticket('WC-95');
    assert.match(repliesOn(t, 954)[0].body, /^\[merge-on-comment\] merged PR #95 at /, 'the newest word, acted on');
    assert.match(repliesOn(t, 953)[0].body, /^\[merge-on-comment\] merged PR #95 at .* \(on comment 954\) — /, 'the older word, spent with it');

    // Its next round: back in Ready to launch with a new PR, reviewed again,
    // no new word from Dane, and that PR merged by hand on GitHub.
    t.status = 'ready to launch';
    t.outcome = null;
    t.comments.push(prOpened(961, 96, 58), { ...pass(962), createdAt: '2026-11-29T12:00:00.000Z' });
    t.comments.find((x) => x.id === 961).createdAt = '2026-11-29T11:59:00.000Z';
    const next = await run(['relay'], fake, gh, fakeStep());
    assert.equal(next.code, 0, next.err.join('\n'));
    assert.equal(lineFor(next.out, 'WC-95').outcome, 'merged-elsewhere', lineFor(next.out, 'WC-95').line);
    assert.ok(!notesOn(t).some((n) => /predates the current review verdict/.test(n.body)), 'no stale-word refusal');
    assert.equal(t.status, 'live');
    assert.equal(merges().length, 1);
  } finally { await fake.close(); }
});

test("the ticket's recorded PR changes while the step runs: nothing merges, and the note names both", async () => {
  const fake = await fakeTracker([ticket(97, 'ready to launch', happy(97))]);
  const { gh, merges } = fakeGh({ 97: green(97), 98: green(98) });
  const runStep = () => {
    fake.ticket('WC-97').comments.push({ ...prOpened(975, 98), createdAt: at(30) });
    return { status: 0, signal: null, error: null, stdout: '', stderr: '' };
  };
  try {
    const r = await run(['relay'], fake, gh, { runStep });
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-97').outcome, 'skip');
    assert.match(notesOn(fake.ticket('WC-97'))[0].body, /^Not merged: the ticket's recorded pull request changed to https:\/\/github\.com\/o\/r\/pull\/98 while the pre-merge step ran \(the step checked PR #97\)/);
    assert.deepEqual(merges(), []);
    assert.equal(fake.ticket('WC-97').status, 'ready to launch');
  } finally { await fake.close(); }
});

test('a merged PR with no word whose target branch GitHub did not name is unchecked, never taken as main', async () => {
  const fake = await fakeTracker([ticket(99, 'ready to launch', [prOpened(991, 99), pass(992)])]);
  const { gh } = fakeGh({ 99: green(99, { state: 'MERGED', mergedAt: '2026-11-29T10:30:00Z', baseRefName: '' }) });
  try {
    for (const argv of [['relay', '--dry-run'], ['relay']]) {
      const r = await run(argv, fake, gh, fakeStep());
      assert.equal(r.code, 1, argv.join(' '));
      assert.deepEqual([lineFor(r.out, 'WC-99').outcome, lineFor(r.out, 'WC-99').detail], ['unchecked', 'PR #99 is merged, but GitHub did not name its target branch "Ticket 99"']);
    }
    assert.deepEqual(fake.writes(), []);
    assert.equal(fake.ticket('WC-99').status, 'ready to launch');
  } finally { await fake.close(); }
});

test('a merged ticket that leaves Ready to launch before its move says no later pass will look, not "the next pass tries again"', async () => {
  // Dane moves it between the re-read and the move: the guarded move answers 409.
  const fake = await fakeTracker([ticket(100, 'ready to launch', [prOpened(1001, 100), pass(1002)])], { refuse: { moveConflict: true } });
  const { gh } = fakeGh({ 100: green(100, { state: 'MERGED', mergedAt: '2026-11-29T10:30:00Z' }) });
  try {
    const r = await run(['relay'], fake, gh, fakeStep());
    assert.equal(r.code, 1);
    const l = lineFor(r.out, 'WC-100');
    assert.equal(l.outcome, 'unchecked');
    assert.match(l.detail, /it left Ready to launch before the move, so it was left where it is and no later pass will look at it; a session should/);
    assert.doesNotMatch(l.detail, /the next pass tries again/);
    assert.ok(r.err.some((l2) => /WC-100: PR #100 MERGED but the ticket moved out of Ready to launch .* no later pass looks at it, so a session should/.test(l2)), r.err.join('\n'));
  } finally { await fake.close(); }
});
