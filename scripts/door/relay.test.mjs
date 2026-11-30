/**
 * `relay --dry-run`, WaveCenter's own merge lane's first slice (WC-290),
 * against a fake tracker (a local HTTP server answering the way the real
 * tracker does, recording every request) and a fake `gh`. Every gate prints
 * its line, a ticket that passes them all prints "would merge", nothing is
 * ever written, and without --dry-run nothing is even read.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { runDoorCommand } from './commands.mjs';
import { afterMerge, checkSummary, githubGate, mergedInEarlierRound, readMarker, relayLine } from './relay.mjs';

const TOKEN = 'fake-token-never-printed-290';
const MACHINE = "[machine] posted by a loop under Dane's token — not his word";
const DANE = 1;
const LOOP = 25;
const REPO = 'o/r';

async function fakeTracker({ tickets = [], unreadable = [], noComments = [], brokenList = false, movedOnSecondRead = {} } = {}) {
  const requests = [];
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const reads = new Map();
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url });
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized' });
    if (req.method !== 'GET') return send(405, { error: 'method' });
    let m = /^\/projects\/wavecenter\/tickets(\?open=true)?$/.exec(req.url);
    if (m) {
      if (brokenList) return send(500, { error: 'boom', message: 'the database is down.' });
      return send(200, { tickets: tickets.filter((t) => !m[1] || t.status !== 'live').map(({ comments, ...rest }) => rest) });
    }
    m = /^\/tickets\/([A-Z0-9-]+)$/.exec(req.url);
    if (m && unreadable.includes(m[1])) return send(500, { error: 'boom' });
    const t = m && byId.get(m[1]);
    if (!t) return send(404, { error: 'not-found' });
    const n = (reads.get(t.id) ?? 0) + 1;
    reads.set(t.id, n);
    if (noComments.includes(t.id)) { const { comments, ...rest } = t; return send(200, rest); }
    if (n > 1 && movedOnSecondRead[t.id]) return send(200, { comments: [], ...t, status: movedOnSecondRead[t.id] });
    return send(200, { comments: [], ...t });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((r) => server.close(r)) };
}

/** A fake `gh pr view`: `prs` maps a PR number to its JSON, or to `{ fail: '...' }`. */
function fakeGh(prs) {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    const n = Number(args[2]);
    const pr = prs[n];
    if (!pr) return { ok: false, stdout: '', stderr: `no pull requests found for ${n}` };
    if (pr.fail) return { ok: false, stdout: '', stderr: pr.fail };
    if (pr.raw) return { ok: true, stdout: pr.raw, stderr: '' };
    return { ok: true, stdout: JSON.stringify(pr), stderr: '' };
  };
  return { gh, calls };
}

async function run(argv, fake, gh, configOver = {}) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_RELAY', TRACKER_TOKEN_RELAY: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), gh,
    config: {
      apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter',
      queueList: '0', operatorId: DANE, operatorName: 'Dane', mergeWords: ['merge', 'ship it'], loopTags: [], githubRepo: REPO,
      preMergeCommand: ['node', '../scripts/pre_merge.mjs'],
      ...configOver,
    },
  });
  return { code, out, err };
}

const ticket = (n, status, comments = [], extra = {}) => ({
  id: `WC-${n}`, project: 'wavecenter', name: `Ticket ${n}`, description: '', status, priority: 'normal',
  assignee: status === 'ready to launch' || status === 'needs your input' ? DANE : null,
  createdAt: `2026-11-${String(n % 28 + 1).padStart(2, '0')}T12:00:00.000Z`, tags: [], comments, ...extra,
});
const at = (minute) => `2026-11-29T10:${String(minute).padStart(2, '0')}:00.000Z`;
const c = (id, body, minute, author = LOOP, parent = null) => ({ id, ticket: 'x', parent, author, body, createdAt: at(minute) });
const prOpened = (id, n, minute = 1) => c(id, `PR opened: https://github.com/${REPO}/pull/${n}\n\n${MACHINE}`, minute);
const pass = (id, minute = 2) => c(id, `REVIEW: PASSED — PASS: looks good\n\n${MACHINE}`, minute);
const sentBack = (id, minute = 2) => c(id, `REVIEW: SENT BACK — fix it\n\n${MACHINE}`, minute);
const word = (id, minute = 3, text = 'merge') => c(id, text, minute, DANE);
const green = (n, extra = {}) => ({
  number: n, state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', headRefOid: 'abcdef1234567890',
  url: `https://github.com/${REPO}/pull/${n}`, statusCheckRollup: [{ __typename: 'CheckRun', name: 'verify', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: at(1) }],
  ...extra,
});
const happy = (n) => [prOpened(n * 10 + 1, n), pass(n * 10 + 2), word(n * 10 + 3)];

function lineFor(out, id) {
  const line = out.find((l) => l.startsWith(`${id}\t`));
  assert.ok(line, `no line for ${id} in:\n${out.join('\n')}`);
  const [, status, outcome, detail] = line.split('\t');
  return { status, outcome, detail, line };
}

test('a ticket that passes every gate prints "would merge", naming the pre-merge step and where it goes', async () => {
  const fake = await fakeTracker({ tickets: [ticket(1, 'ready to launch', happy(1))] });
  const { gh, calls } = fakeGh({ 1: green(1) });
  try {
    const r = await run(['relay', '--dry-run'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    const l = lineFor(r.out, 'WC-1');
    assert.equal(l.status, 'ready to launch');
    assert.equal(l.outcome, 'would-merge');
    assert.match(l.detail, /^would first run the pre-merge step `node \.\.\/scripts\/pre_merge\.mjs` for abcdef123456 \(not run in a dry run\), then merge PR #1 \(open, 1 check\(s\) green, no conflicts\); then "Live" because no "Next slice:" line in the description "Ticket 1"$/);
    assert.equal(r.err[0], 'relay — DRY RUN, nothing will be written: 1 "Ready to launch", 0 "Needs your input" in list 0');
    assert.equal(r.err.at(-1), 'relay done: 1 ticket(s) looked at, nothing written (dry run).');
    assert.deepEqual(calls[0], ['pr', 'view', '1', '--repo', REPO, '--json', 'state,isDraft,mergeable,mergeStateStatus,statusCheckRollup,url,headRefOid,number,headRefName,baseRefName,mergedAt,reviewDecision']);
  } finally { await fake.close(); }
});

test('each gate prints its own line, and nothing is ever written', async () => {
  const tickets = [
    // wrong author: "merge" written by a loop's seat, not Dane's
    ticket(2, 'ready to launch', [prOpened(21, 2), pass(22), c(23, 'merge', 3, LOOP)]),
    // a loop's note under Dane's seat is not his word either
    ticket(3, 'ready to launch', [prOpened(31, 3), pass(32), c(33, `merge\n\n${MACHINE}`, 3, DANE)]),
    // old word: his merge predates the newest PASS
    ticket(4, 'ready to launch', [prOpened(41, 4), word(43, 1), pass(42, 2)]),
    // no PASS at all
    ticket(5, 'ready to launch', [prOpened(51, 5), word(53)]),
    // the newest verdict is a send-back
    ticket(6, 'ready to launch', [prOpened(61, 6), pass(62, 1), sentBack(64, 2), word(63, 3)]),
    // no PR recorded
    ticket(7, 'ready to launch', [pass(72), word(73)]),
    ticket(8, 'ready to launch', happy(8)), // red
    ticket(9, 'ready to launch', happy(9)), // behind
    ticket(10, 'ready to launch', happy(10)), // conflicting
    ticket(11, 'ready to launch', happy(11)), // closed
    ticket(12, 'ready to launch', happy(12)), // checks running
    ticket(13, 'ready to launch', happy(13)), // ticket moved
    ticket(14, 'ready to launch', happy(14)), // already merged
    ticket(15, 'ready to launch', happy(15)), // draft
    ticket(16, 'ready to launch', happy(16)), // no checks
    ticket(17, 'ready to launch', [prOpened(171, 17), pass(172)]), // no word at all
    ticket(18, 'needs your input', [c(181, 'a question card', 1), c(182, 'my answer', 2, DANE)]),
    ticket(19, 'in review', happy(19)), // not his status: not looked at
  ];
  const fake = await fakeTracker({ tickets, movedOnSecondRead: { 'WC-13': 'rework' } });
  const red = { statusCheckRollup: [{ __typename: 'CheckRun', name: 'verify', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: at(1) }] };
  const { gh } = fakeGh({
    2: green(2), 3: green(3), 17: green(17),
    8: green(8, red), 9: green(9, { mergeStateStatus: 'BEHIND' }), 10: green(10, { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }),
    11: green(11, { state: 'CLOSED' }), 12: green(12, { statusCheckRollup: [{ __typename: 'CheckRun', name: 'verify', status: 'IN_PROGRESS', startedAt: at(1) }] }),
    13: green(13), 14: green(14, { state: 'MERGED' }), 15: green(15, { isDraft: true }), 16: green(16, { statusCheckRollup: [] }),
  });
  try {
    const r = await run(['relay', '--dry-run'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    const want = {
      'WC-2': ['nothing', 'no unhandled merge command from the operator'],
      'WC-3': ['nothing', 'no unhandled merge command from the operator'],
      'WC-4': ['would-refuse', 'the merge command predates the current review verdict — it authorized an earlier round'],
      'WC-5': ['would-refuse', 'no review verdict on this ticket — loop-review has not passed it'],
      'WC-6': ['would-refuse', 'the most recent review verdict is not a PASS'],
      'WC-7': ['would-refuse', 'no "PR opened:" comment on this ticket — nothing to merge'],
      'WC-8': ['would-refuse', 'checks are red: verify (FAILURE)'],
      'WC-9': ['would-update-branch', 'PR #9: the branch is behind main — this machine catches it up and the checks re-run'],
      'WC-10': ['would-refuse', "PR #10: GitHub reports this branch as CONFLICTING, and this pass did not cross-check it against git — treated as a conflict because an unconfirmed conflict is still not something to merge — the catch-up ticket filing is not on WaveCenter's own door yet (WC-306); the old relay still files it"],
      'WC-11': ['would-refuse', 'the PR is CLOSED, not open'],
      'WC-12': ['waiting', 'PR #12: checks still running: verify'],
      'WC-13': ['skip', 'it moved to "rework" during this pass — left where it is'],
      'WC-14': ['would-finish-merged', 'PR #14 is already merged; would move the ticket to "Live" because no "Next slice:" line in the description, then record it and tell in-flight tickets main moved'],
      'WC-15': ['would-refuse', 'the PR is still a draft'],
      'WC-16': ['would-refuse', 'the PR reports no checks at all — nothing verified this branch'],
      'WC-17': ['nothing', 'no unhandled merge command from the operator'],
    };
    for (const [id, [outcome, detail]] of Object.entries(want)) {
      const l = lineFor(r.out, id);
      assert.equal(l.outcome, outcome, `${id}: ${l.line}`);
      assert.equal(l.detail, `${detail} "Ticket ${id.slice(3)}"`, `${id}: ${l.line}`);
    }
    const nyi = lineFor(r.out, 'WC-18');
    assert.equal(nyi.status, 'needs your input');
    assert.equal(nyi.outcome, 'nothing');
    assert.match(nyi.detail, /WC-293/);
    assert.ok(!r.out.some((l) => l.startsWith('WC-19\t')), 'a ticket in a machine status is not looked at');
    assert.equal(r.out.length, 17);
    assert.equal(r.err[0], 'relay — DRY RUN, nothing will be written: 16 "Ready to launch", 1 "Needs your input" in list 0');
    assert.deepEqual(fake.requests.filter((q) => q.method !== 'GET'), [], 'a dry run writes nothing');
    assert.ok(![...r.out, ...r.err].some((l) => l.includes(TOKEN)), 'the token is never printed');
  } finally { await fake.close(); }
});

test('a refusal an earlier pass already wrote is quiet; a spent word never acts again; a newer word does', async () => {
  const refusedMarker = (id, parent, why) => c(id, `[merge-on-comment] refused: ${why} — 2026-11-29T10:05:00.000Z\n\n${MACHINE}`, 5, 28, parent);
  const tickets = [
    ticket(20, 'ready to launch', [...happy(20), refusedMarker(204, 203, 'checks are red: verify (FAILURE)')]),
    ticket(21, 'ready to launch', [...happy(21), refusedMarker(214, 213, 'checks are red: verify (FAILURE)')]),
    ticket(22, 'ready to launch', [...happy(22), c(224, `[merge-on-comment] merged PR #22 at 2026-11-29T10:06:00Z — 2026-11-29T10:06:01.000Z\n\n${MACHINE}`, 6, 28, 223)]),
    ticket(23, 'ready to launch', [...happy(23), c(234, `[merge-on-comment] merged PR #23 at x — 2026-11-29T10:06:01.000Z\n\n${MACHINE}`, 6, 28, 233), word(235, 7)]),
  ];
  const fake = await fakeTracker({ tickets });
  const red = { statusCheckRollup: [{ __typename: 'CheckRun', name: 'verify', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: at(1) }] };
  const { gh } = fakeGh({ 20: green(20, red), 21: green(21, { mergeable: 'CONFLICTING' }), 22: green(22), 23: green(23) });
  try {
    const r = await run(['relay', '--dry-run'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.deepEqual([lineFor(r.out, 'WC-20').outcome, lineFor(r.out, 'WC-20').detail], ['refused-quiet', 'checks are red: verify (FAILURE) (already said; nothing posted) "Ticket 20"']);
    assert.equal(lineFor(r.out, 'WC-21').outcome, 'would-refuse', 'a different reason is news');
    assert.deepEqual([lineFor(r.out, 'WC-22').outcome, lineFor(r.out, 'WC-22').detail], ['nothing', 'no unhandled merge command from the operator "Ticket 22"']);
    assert.equal(lineFor(r.out, 'WC-23').outcome, 'would-merge');
  } finally { await fake.close(); }
});

test('markers and [machine] stamps the tracker stored with markdown escapes read the same as plain ones', async () => {
  const esc = (t) => t.replace(/([[\]])/g, '\\$1');
  const escMachine = esc(MACHINE);
  const tickets = [
    // a spent word whose marker was stored escaped: never judged again
    ticket(40, 'ready to launch', [...happy(40), c(404, `${esc('[merge-on-comment]')} merged PR #40 at x — 2026-11-29T10:06:01.000Z\n\n${escMachine}`, 6, 28, 403)]),
    // a refusal stored escaped, its stamp escaped too: still quiet
    ticket(41, 'ready to launch', [...happy(41), c(414, `${esc('[merge-on-comment]')} refused: checks are red: verify (FAILURE) — 2026-11-29T10:05:00.000Z\n\n${escMachine}`, 5, 28, 413)]),
  ];
  const fake = await fakeTracker({ tickets });
  const red = { statusCheckRollup: [{ __typename: 'CheckRun', name: 'verify', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: at(1) }] };
  const { gh } = fakeGh({ 40: green(40), 41: green(41, red) });
  try {
    const r = await run(['relay', '--dry-run'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.deepEqual([lineFor(r.out, 'WC-40').outcome, lineFor(r.out, 'WC-40').detail], ['nothing', 'no unhandled merge command from the operator "Ticket 40"']);
    assert.equal(lineFor(r.out, 'WC-41').outcome, 'refused-quiet');
  } finally { await fake.close(); }
  assert.equal(readMarker(`\\[merge-on-comment\\] refused: x — 2026-11-29T10:00:00Z\n\n\\[machine\\] posted by a loop`).kind, 'refused');
});

test('a Ready to launch ticket whose own PR is already merged prints would-finish-merged, word or no word', async () => {
  const record = (id, n, minute) => c(id, `Merged: PR #${n} (https://github.com/${REPO}/pull/${n}) was merged.\n\n${MACHINE}`, minute);
  const tickets = [
    // no word: merged elsewhere (the #256 case)
    ticket(50, 'ready to launch', [prOpened(501, 50), pass(502)]),
    // no word, a next slice left: goes back to Queued
    ticket(51, 'ready to launch', [prOpened(511, 51), pass(512)], { description: 'Next slice: WC-999 the rest' }),
    // his word, PR merged after the PASS
    ticket(52, 'ready to launch', happy(52)),
    // his word, PR merged BEFORE the newest PASS: an earlier round's
    ticket(53, 'ready to launch', happy(53)),
    // no word, merge recorded and reviewed again since: an earlier round's
    ticket(54, 'ready to launch', [prOpened(541, 54, 1), record(542, 54, 2), pass(543, 4)]),
    // no word, PR open: nothing
    ticket(55, 'ready to launch', [prOpened(551, 55), pass(552)]),
    // no word, GitHub unreadable: unchecked, never a guess
    ticket(56, 'ready to launch', [prOpened(561, 56), pass(562)]),
  ];
  const fake = await fakeTracker({ tickets });
  const merged = (n, mergedAt) => green(n, { state: 'MERGED', mergedAt });
  const { gh } = fakeGh({ 50: merged(50, at(9)), 51: merged(51, at(9)), 52: merged(52, at(9)), 53: merged(53, at(1)), 54: merged(54, at(1)), 55: green(55), 56: { fail: 'HTTP 502' } });
  try {
    const r = await run(['relay', '--dry-run'], fake, gh);
    assert.equal(r.code, 1, 'WC-56 could not be read');
    const want = {
      'WC-50': ['would-finish-merged', `PR #50 is already merged with no merge word here; would move the ticket to "Live" because no "Next slice:" line in the description, then record it and tell in-flight tickets main moved`],
      'WC-51': ['would-finish-merged', `PR #51 is already merged with no merge word here; would move the ticket to "Queued" because the description says more remains — "Next slice: WC-999 the rest", then record it and tell in-flight tickets main moved`],
      'WC-52': ['would-finish-merged', `PR #52 is already merged (at ${at(9)}); would move the ticket to "Live" because no "Next slice:" line in the description, then record it and tell in-flight tickets main moved`],
      'WC-53': ['stale-merged', `PR #53 merged at ${at(1)}, before the newest PASS verdict, so it belongs to an earlier round — refused as before`],
      'WC-54': ['nothing', "PR #54's merge is already recorded here and the ticket has been reviewed again since, so its new pull request was never recorded"],
      'WC-55': ['nothing', 'no unhandled merge command from the operator'],
      'WC-56': ['unchecked', 'could not read PR #56: HTTP 502'],
    };
    for (const [id, [outcome, detail]] of Object.entries(want)) {
      const l = lineFor(r.out, id);
      assert.equal(l.outcome, outcome, `${id}: ${l.line}`);
      assert.equal(l.detail, `${detail} "Ticket ${id.slice(3)}"`, `${id}: ${l.line}`);
    }
    assert.ok(r.err.some((l) => /WC-56: could not read PR #56 from GitHub \(HTTP 502\) to see whether it is already merged/.test(l)), r.err.join('\n'));
    assert.deepEqual(fake.requests.filter((q) => q.method !== 'GET'), [], 'a dry run writes nothing');
  } finally { await fake.close(); }

  assert.equal(mergedInEarlierRound([record(1, 7, 2), pass(2, 1)], 7), false, 'a record with no newer verdict is this round\'s own merge');
});

test('without --dry-run it exits 2 and asks the tracker nothing', async () => {
  const fake = await fakeTracker({ tickets: [ticket(1, 'ready to launch', happy(1))] });
  const { gh, calls } = fakeGh({ 1: green(1) });
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 2);
    assert.match(r.err.join('\n'), /^relay: not built yet: WC-291 /);
    assert.deepEqual(r.out, []);
    assert.deepEqual(fake.requests, []);
    assert.deepEqual(calls, []);
  } finally { await fake.close(); }
});

test('what cannot be read says so and exits 1; the other tickets are still decided', async () => {
  const tickets = [
    ticket(30, 'ready to launch', happy(30)), // ticket unreadable
    ticket(31, 'ready to launch', happy(31)), // gh fails
    ticket(32, 'ready to launch', happy(32)), // gh answers non-JSON
    ticket(33, 'ready to launch', [c(331, `PR opened: https://github.com/someone/else/pull/33\n\n${MACHINE}`, 1), pass(332), word(333)]),
    ticket(34, 'ready to launch', happy(34)),
    ticket(35, 'ready to launch', null), // read back without a comments list
  ];
  const fake = await fakeTracker({ tickets, unreadable: ['WC-30'], noComments: ['WC-35'] });
  const { gh } = fakeGh({ 31: { fail: 'HTTP 502' }, 32: { raw: 'not json' }, 34: green(34) });
  try {
    const r = await run(['relay', '--dry-run'], fake, gh);
    assert.equal(r.code, 1);
    assert.equal(lineFor(r.out, 'WC-30').outcome, 'unchecked');
    assert.equal(lineFor(r.out, 'WC-31').detail, 'could not read PR #31 "Ticket 31"');
    assert.equal(lineFor(r.out, 'WC-32').detail, 'PR #32 unreadable "Ticket 32"');
    assert.equal(lineFor(r.out, 'WC-33').detail, 'PR #33 is in another repository (someone/else) "Ticket 33"');
    assert.equal(lineFor(r.out, 'WC-34').outcome, 'would-merge');
    assert.deepEqual([lineFor(r.out, 'WC-35').outcome, lineFor(r.out, 'WC-35').detail], ['unchecked', 'the ticket came back without its comments "Ticket 35"']);
    assert.ok(r.err.some((l) => /WC-35: the tracker gave the ticket without its comments/.test(l)), r.err.join('\n'));
    assert.ok(r.err.includes('\nUNCHECKED — 5 step(s) failed and say so:'), r.err.join('\n'));
    assert.equal(r.err.at(-1), 'relay done: 6 ticket(s) looked at, nothing written (dry run).');
  } finally { await fake.close(); }

  const broken = await fakeTracker({ brokenList: true });
  try {
    const r = await run(['relay', '--dry-run'], broken, fakeGh({}).gh);
    assert.equal(r.code, 1);
    assert.match(r.err.join('\n'), /relay: could not read the queue: the tracker answered HTTP 500: the database is down\./);
  } finally { await broken.close(); }
});

test('the pieces: markers, checks, GitHub gate, destination, line', () => {
  assert.deepEqual(readMarker(`[merge-on-comment] refused: no PR — nothing to merge — 2026-11-29T10:00:00Z\n\n${MACHINE}`), { kind: 'refused', reason: 'no PR — nothing to merge', at: '2026-11-29T10:00:00Z' });
  assert.equal(readMarker('[merge-on-comment] merged PR #1 at 2026 — 2026-11-29T10:00:00Z').kind, 'spent');
  assert.equal(readMarker('[merge-on-comment] conflict hand-off on PR #9').kind, 'refused');
  assert.equal(readMarker('merge'), null);

  const rerun = checkSummary([
    { __typename: 'CheckRun', name: 'verify', workflowName: 'ci', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: at(1) },
    { __typename: 'CheckRun', name: 'verify', workflowName: 'ci', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: at(2) },
    { __typename: 'StatusContext', context: 'Vercel', state: 'SUCCESS' },
  ]);
  assert.deepEqual(rerun, { total: 2, failed: [], pending: [] });
  assert.deepEqual(checkSummary([
    { __typename: 'CheckRun', name: 'verify', status: 'COMPLETED', conclusion: 'SUCCESS' },
    { __typename: 'CheckRun', name: 'verify', status: 'COMPLETED', conclusion: 'FAILURE' },
  ]).failed, ['verify (cannot tell which of its 2 runs is newest)']);

  assert.equal(githubGate(green(1, { mergeable: 'UNKNOWN' })).action, 'wait');
  assert.equal(githubGate(green(1, { mergeable: 'CONFLICTING' })).action, 'conflict');
  assert.deepEqual(githubGate(green(1, { mergeStateStatus: 'WEIRD', mergeable: '' })), { action: 'refuse', reason: 'CANNOT TELL — GitHub reported a merge state this gate does not know how to read (mergeStateStatus "WEIRD", mergeable "absent")' });
  assert.equal(githubGate(green(1, { mergeStateStatus: '' })).reason, 'CANNOT TELL — GitHub reported a merge state this gate does not know how to read (no mergeStateStatus at all, mergeable "MERGEABLE")');

  assert.deepEqual(afterMerge('Goal\n\nNext slice: WC-291 merges'), { status: 'Queued', why: 'the description says more remains — "Next slice: WC-291 merges"' });
  assert.equal(afterMerge('**Next slice:** none.').status, 'Live');
  assert.equal(relayLine({ id: 'WC-1', status: 'ready to launch', name: 'N' }, 'nothing', 'why'), 'WC-1\tready to launch\tnothing\twhy "N"');
});

test('a BLOCKED merge names the review rule when GitHub gave one, and says CANNOT TELL in the old words when it did not', async () => {
  assert.deepEqual(githubGate(green(1, { mergeStateStatus: 'BLOCKED', reviewDecision: 'REVIEW_REQUIRED' })), { action: 'refuse', reason: 'GitHub is holding the merge because a required review has not been given' });
  assert.deepEqual(githubGate(green(1, { mergeStateStatus: 'BLOCKED', reviewDecision: 'CHANGES_REQUESTED' })), { action: 'refuse', reason: 'GitHub is holding the merge because a reviewer requested changes' });
  const cannotTell = 'CANNOT TELL which rule — GitHub reports the merge is blocked while every check this gate can read is green, and it did not name the rule. It is not necessarily a missing review: a conflict GitHub has not finished recomputing reads exactly like this, so re-read the PR before acting on it';
  for (const reviewDecision of [undefined, '', 'APPROVED']) {
    assert.deepEqual(githubGate(green(1, { mergeStateStatus: 'BLOCKED', reviewDecision })), { action: 'refuse', reason: cannotTell });
  }

  // The old lane already wrote the same refusal: quiet, so no second comment once WC-291 writes.
  const marker = (id, parent, why) => c(id, `[merge-on-comment] refused: ${why} — 2026-11-29T10:05:00.000Z\n\n${MACHINE}`, 5, 28, parent);
  const tickets = [
    ticket(60, 'ready to launch', [...happy(60), marker(604, 603, 'GitHub is holding the merge because a required review has not been given')]),
    ticket(61, 'ready to launch', [...happy(61), marker(614, 613, cannotTell)]),
    ticket(62, 'ready to launch', happy(62)),
  ];
  const fake = await fakeTracker({ tickets });
  const { gh } = fakeGh({
    60: green(60, { mergeStateStatus: 'BLOCKED', reviewDecision: 'REVIEW_REQUIRED' }),
    61: green(61, { mergeStateStatus: 'BLOCKED', reviewDecision: '' }),
    62: green(62, { mergeStateStatus: 'BLOCKED', reviewDecision: 'CHANGES_REQUESTED' }),
  });
  try {
    const r = await run(['relay', '--dry-run'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-60').outcome, 'refused-quiet');
    assert.equal(lineFor(r.out, 'WC-61').outcome, 'refused-quiet');
    assert.deepEqual([lineFor(r.out, 'WC-62').outcome, lineFor(r.out, 'WC-62').detail], ['would-refuse', 'GitHub is holding the merge because a reviewer requested changes "Ticket 62"']);
  } finally { await fake.close(); }
});

test('no operator named: nothing is read as his word, the ticket is unchecked and the exit is 1', async () => {
  const tickets = [
    // a merge comment with no author at all: Number(null) is 0, and so is Number(null) for a missing operator
    ticket(70, 'ready to launch', [prOpened(701, 70), pass(702), c(703, 'merge', 3, null)]),
  ];
  for (const operatorId of [null, undefined, '']) {
    const fake = await fakeTracker({ tickets });
    const { gh } = fakeGh({ 70: green(70) });
    try {
      const r = await run(['relay', '--dry-run'], fake, gh, { operatorId });
      assert.equal(r.code, 1, `operatorId ${JSON.stringify(operatorId)}: ${r.out.join('\n')}`);
      assert.deepEqual([lineFor(r.out, 'WC-70').outcome, lineFor(r.out, 'WC-70').detail], ['unchecked', "no operator is named, so his word cannot be told from anyone else's \"Ticket 70\""]);
      assert.ok(r.err.some((l) => /WC-70: spirality\.project\.json names no operator/.test(l)), r.err.join('\n'));
      assert.deepEqual(fake.requests.filter((q) => q.method !== 'GET'), []);
    } finally { await fake.close(); }
  }

  // With the operator named, an authorless "merge" is still nobody's word.
  const fake = await fakeTracker({ tickets });
  const { gh } = fakeGh({ 70: green(70) });
  try {
    const r = await run(['relay', '--dry-run'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-70').outcome, 'nothing');
  } finally { await fake.close(); }
});
