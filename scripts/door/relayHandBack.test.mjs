/**
 * WaveCenter's own merge lane carries out Dane's answers and close words
 * (WC-293): his answer to the newest question card on a `Needs your input`
 * ticket moves it by the contract's table, and his close word on a
 * `Ready to launch` ticket closes it once its work is merged. Run against a
 * fake tracker that keeps what is written to it (a local HTTP server
 * answering the way the real tracker does) and a fake `gh`. Every real pass
 * is run twice: the second must write nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { runDoorCommand } from './commands.mjs';
import {
  answerToCard, closePlan, handBackPlan, isCloseWord, latestCloseRefusal, showsDone, showsFailure, unstuckPullRequest,
} from './handBack.mjs';

const TOKEN = 'fake-token-never-printed-293';
const MACHINE = "[machine] posted by a loop through WaveCenter's own door — not Dane's word";
const DANE = 1;
const LOOP = 25;
const RELAY_SEAT = 28;
const REPO = 'o/r';

/**
 * A tracker that keeps state. `refuse`: { move, reply, outcome }; `moveSticksAs` makes a move read back as another status;
 * `readBackFails` makes that many ticket reads fail right after a move it took.
 */
async function fakeTracker(tickets, { refuse = {}, moveSticksAs = null, readBackFails = 0 } = {}) {
  let failReads = 0;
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
      if (req.method === 'GET' && !m[2]) {
        if (failReads > 0) { failReads -= 1; return send(503, { error: 'unavailable', message: 'read refused' }); }
        return send(200, structuredClone(t));
      }
      if (req.method === 'POST' && m[2]) {
        if (body.parent != null && refuse.reply) return send(500, { error: 'boom', message: 'reply refused' });
        const cm = { id: nextComment++, ticket: t.id, parent: body.parent ?? null, author: RELAY_SEAT, body: body.body, createdAt: new Date(Date.UTC(2026, 10, 29, 11, 0, 0) + nextComment * 1000).toISOString() };
        t.comments.push(cm);
        return send(201, cm);
      }
      if (req.method === 'PATCH' && !m[2]) {
        if (body.ifStatus && body.ifStatus !== t.status) return send(409, { error: 'conflict', message: `the ticket is "${t.status}", not "${body.ifStatus}".` });
        if ('status' in body && refuse.move) return send(500, { error: 'boom', message: 'move refused' });
        if ('outcome' in body && refuse.outcome) return send(500, { error: 'boom', message: 'outcome refused' });
        if ('outcome' in body && t.status !== 'live' && body.outcome != null) return send(400, { error: 'not-closed', message: 'How It Ended is only for a closed ticket.' });
        if ('status' in body) { t.status = moveSticksAs ?? body.status; failReads = readBackFails; }
        if ('assignee' in body) t.assignee = body.assignee;
        if ('outcome' in body) t.outcome = body.outcome;
        return send(200, structuredClone(t));
      }
      return send(405, { error: 'method' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`, requests, refuse,
    ticket: (id) => byId.get(id),
    writes: () => requests.filter((q) => q.method !== 'GET'),
    close: () => new Promise((r) => server.close(r)),
  };
}

/** A fake `gh pr view`: `prs` maps a number to `{ state }` or `{ fail }`. Anything else it is asked is recorded. */
function fakeGh(prs) {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    if (args[1] === 'list') return { ok: true, stdout: '[]', stderr: '' };
    const n = Number(args[2]);
    const pr = prs[n];
    if (!pr) return { ok: false, stdout: '', stderr: `no pull requests found for ${n}` };
    if (pr.fail) return { ok: false, stdout: '', stderr: pr.fail };
    return { ok: true, stdout: JSON.stringify({ number: n, url: `https://github.com/${REPO}/pull/${n}`, baseRefName: 'main', ...pr }), stderr: '' };
  };
  return { gh, calls, writes: () => calls.filter((a) => a[1] !== 'view' && a[1] !== 'list') };
}

async function run(argv, fake, gh) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_RELAY', TRACKER_TOKEN_RELAY: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), gh, nowIso: () => '2026-11-29T11:31:00.000Z',
    runStep: () => { throw new Error('the pre-merge step must not run here'); },
    git: (args) => ({ status: args[0] === 'fetch' ? 0 : 2, stdout: '', stderr: '' }),
    config: {
      apiUrl: fake.baseUrl, pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter',
      queueList: '0', operatorId: DANE, operatorName: 'Dane', mergeWords: ['merge', 'ship it'], loopTags: [], githubRepo: REPO,
      preMergeCommand: ['node', '../scripts/pre_merge.mjs'],
    },
  });
  assert.ok(![...out, ...err].some((l) => l.includes(TOKEN)), 'the token is never printed');
  return { code, out, err };
}

const ticket = (n, status, comments = [], extra = {}) => ({
  id: `WC-${n}`, project: 'wavecenter', name: `Ticket ${n}`, description: '', status, priority: 'normal',
  assignee: DANE, type: 'feature', startedBy: 'operator', outcome: null,
  createdAt: `2026-11-${String(n % 28 + 1).padStart(2, '0')}T12:00:00.000Z`, tags: [], comments, ...extra,
});
const at = (minute) => `2026-11-29T10:${String(minute).padStart(2, '0')}:00.000Z`;
const c = (id, body, minute, author = LOOP, parent = null) => ({ id, ticket: 'x', parent, author, body, createdAt: at(minute) });
const prOpened = (id, n, minute = 1) => c(id, `PR opened: https://github.com/${REPO}/pull/${n}\n\n${MACHINE}`, minute);
const card = (id, minute = 5, move = 'Reply') => c(id, `**WHAT'S GOING ON**\n\nA question.\n\n${'#'.repeat(29)}\nNEEDED FROM DANE: Pick (a) or (b).\nYour move: ${move} — say which\n${'#'.repeat(29)}\n\n${MACHINE}`, minute);
const his = (id, text, minute = 7) => c(id, text, minute, DANE);
const doneUnder = (id, parent, minute = 8) => c(id, `[bus-relay-handback-done] Your answer was delivered and this ticket was returned to "Queued".\n\n${MACHINE}`, minute, RELAY_SEAT, parent);

function lineFor(out, id) {
  const lines = out.filter((l) => l.startsWith(`${id}\t`));
  assert.ok(lines.length, `no line for ${id} in:\n${out.join('\n')}`);
  const [, status, outcome, detail] = lines.at(-1).split('\t');
  return { status, outcome, detail, line: lines.at(-1) };
}
const repliesOn = (t, parent) => t.comments.filter((x) => x.author === RELAY_SEAT && String(x.parent) === String(parent));

// ── The rules, without a network ────────────────────────────────────────────

test('close words are whole comments only; "done" is not one', () => {
  for (const w of ['close', 'Close it.', '**close this ticket**', 'yes, close it', 'closed!']) assert.ok(isCloseWord(w), w);
  for (const w of ['done', 'nothing to do', 'close it after the merge', 'please merge', '']) assert.ok(!isCloseWord(w), w);
});

test('the answer is his newest comment newer than the newest card; nothing older counts', () => {
  const rules = { operatorId: DANE, loopTags: [], who: 'Dane' };
  assert.equal(answerToCard([card(1, 5), his(2, 'a', 3)], rules).state, 'none', 'older than the card');
  assert.equal(answerToCard([his(2, 'a', 3), card(1, 5), his(3, 'b', 6), his(4, 'c', 7)], rules).answer.id, 4);
  assert.equal(answerToCard([card(1, 2), his(2, 'a', 3), card(3, 5)], rules).state, 'none', 'an answer to an earlier card');
  assert.equal(answerToCard([his(2, 'a', 3)], rules).state, 'no-question');
  // A card has to be a loop's note: his own words with the banner in them are not a card.
  assert.equal(answerToCard([his(1, 'NEEDED FROM DANE: x', 2), his(2, 'a', 3)], rules).state, 'no-question');
  // A loop's note under his seat is not his answer.
  assert.equal(answerToCard([card(1, 5), c(2, `close it\n\n${MACHINE}`, 7, DANE)], rules).state, 'none');
  // A reply (parent set) is never the answer.
  assert.equal(answerToCard([card(1, 5), c(2, 'a', 7, DANE, 1)], rules).state, 'none');
  assert.equal(answerToCard([card(1, 5), c(2, `HELD BY HAND — Dane is working this\n\n${MACHINE}`, 6), his(3, 'a', 7)], rules).state, 'hand-held');
  assert.equal(answerToCard([c(2, `HELD BY HAND — Dane is working this\n\n${MACHINE}`, 4), card(1, 5), his(3, 'a', 7)], rules).state, 'answered', 'a newer card ends the hold');
});

test('the hand-back table, decided', () => {
  const answered = (text = 'go with (a)') => ({ state: 'answered', answer: { id: 9, body: text } });
  const plan = (pr, extra = {}) => handBackPlan({ verdict: answered(extra.text), replies: [], pr, merged: () => extra.dest ?? { status: 'Live', why: 'x' } });
  assert.deepEqual([plan(null).act, plan(null).target], ['move', 'queued']);
  assert.equal(plan({ number: 2, state: 'OPEN' }).target, 'rework');
  assert.equal(plan({ number: 2, state: 'MERGED' }).target, 'live');
  assert.equal(plan({ number: 2, state: 'MERGED' }, { dest: { status: 'Queued', why: 'more remains' } }).target, 'queued');
  assert.equal(plan({ number: 2, state: 'CLOSED' }).target, 'queued');
  assert.equal(plan({ number: 2, state: '', why: 'gh failed' }).act, 'cannot-tell');
  const close = plan({ number: 2, state: 'OPEN' }, { text: 'close it' });
  assert.equal(close.target, 'live');
  assert.match(close.why, /PR #2 is still open and was not touched/);
  assert.equal(plan({ number: 2, state: '', why: 'gh failed' }, { text: 'close it' }).target, 'live', 'a close word is decided before the PR state');
  const spent = handBackPlan({ verdict: answered(), replies: [doneUnder(10, 9)], pr: null });
  assert.equal(spent.act, 'handled');
});

test('markers: done and failure are told apart; the close refusal reads back its reason', () => {
  assert.ok(showsDone([doneUnder(1, 9)]));
  assert.ok(!showsFailure([doneUnder(1, 9)]), 'the done marker is not a failure note');
  assert.ok(showsFailure([c(1, `[bus-relay-handback] Your answer was read, but ...\n\n${MACHINE}`, 1, RELAY_SEAT, 9)]));
  assert.ok(showsDone([c(1, '\\[bus-relay-handback-done\\] escaped by the editor', 1, RELAY_SEAT, 9)]));
  assert.equal(latestCloseRefusal([c(1, `[bus-relay-close-refused] Not closed yet: its own PR #3 is still open, so its work is not live yet.\n\nThis ticket stays.\n\n${MACHINE}`, 1, RELAY_SEAT, 9)]), 'its own PR #3 is still open, so its work is not live yet');
  assert.equal(latestCloseRefusal([]), null);
});

test('a catch-up ticket names the PR it was filed to unstick under "## The branch"', () => {
  assert.deepEqual(unstuckPullRequest('## What is wrong\n\nx\n\n## The branch\n\n- PR: https://github.com/o/r/pull/50\n- Branch: `b`\n\n## Scope'), { url: 'https://github.com/o/r/pull/50', owner: 'o', repo: 'r', number: 50 });
  assert.equal(unstuckPullRequest('- PR: https://github.com/o/r/pull/50'), null, 'only under its heading');
  assert.equal(unstuckPullRequest(''), null);
});

test('the close plan: Live only when the work is merged', () => {
  const v = { state: 'answered', answer: { id: 9, body: 'close it' } };
  assert.equal(closePlan({ verdict: v, replies: [], ownPr: { number: 3, state: 'MERGED' } }).act, 'move');
  assert.equal(closePlan({ verdict: v, replies: [], ownPr: null, unstuckPr: { number: 50, state: 'MERGED' } }).act, 'move');
  const open = closePlan({ verdict: v, replies: [], ownPr: { number: 3, state: 'OPEN' } });
  assert.deepEqual([open.act, open.pending], ['refuse', true]);
  assert.equal(closePlan({ verdict: v, replies: [], ownPr: { number: 3, state: 'CLOSED' } }).pending, false);
  assert.equal(closePlan({ verdict: v, replies: [], ownPr: null, unstuckPr: null }).act, 'refuse');
  assert.equal(closePlan({ verdict: v, replies: [], ownPr: { number: 3, state: '', why: 'x' } }).act, 'cannot-tell');
  assert.equal(closePlan({ verdict: { state: 'answered', answer: { id: 9, body: 'merge' } }, replies: [] }).act, 'not-close');
});

// ── Needs your input, for real ──────────────────────────────────────────────

test('each row of the hand-back table moves the ticket where the table says, once; a second pass writes nothing', async () => {
  const fake = await fakeTracker([
    ticket(1, 'needs your input', [card(11), his(12, 'go with (a)')]),
    ticket(2, 'needs your input', [prOpened(21, 2), card(22), his(23, 'go with (a)')]),
    ticket(3, 'needs your input', [prOpened(31, 3), card(32), his(33, 'ran it — done')]),
    ticket(4, 'needs your input', [prOpened(41, 4), card(42), his(43, 'go')], { description: 'Next slice: the second screen' }),
    ticket(5, 'needs your input', [prOpened(51, 5), card(52), his(53, 'try again')]),
    ticket(6, 'needs your input', [prOpened(61, 6), card(62, 5, 'Close'), his(63, 'Close it.')]),
  ]);
  const { gh, writes } = fakeGh({ 2: { state: 'OPEN' }, 3: { state: 'MERGED' }, 4: { state: 'MERGED' }, 5: { state: 'CLOSED' }, 6: { state: 'OPEN' } });
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(r.err[0], 'relay: 0 "Ready to launch", 6 "Needs your input" in list 0');
    const want = {
      'WC-1': ['queued', null, 12, 'nothing has been built for this ticket (no "PR opened:" line on it)'],
      'WC-2': ['rework', null, 23, 'PR #2 is still open — the branch behind it is the work'],
      'WC-3': ['live', 'done', 33, 'PR #3 is already merged — this work is live'],
      'WC-4': ['queued', null, 43, 'PR #4 is already merged, but the description says more remains — "Next slice: the second screen"'],
      'WC-5': ['queued', null, 53, 'PR #5 was closed without merging — there is nothing to continue'],
      'WC-6': ['live', null, 63, 'your answer says to close it — note PR #6 is still open and was not touched'],
    };
    const shown = { queued: 'Queued', rework: 'Rework', live: 'Live' };
    for (const [id, [status, outcome, answerId, why]] of Object.entries(want)) {
      const l = lineFor(r.out, id);
      assert.equal(l.outcome, 'handed-back', l.line);
      assert.equal(l.detail, `-> "${shown[status]}" on Dane's comment ${answerId}, marker verified: ${why} "Ticket ${id.slice(3)}"`);
      const t = fake.ticket(id);
      assert.equal(t.status, status, id);
      assert.equal(t.assignee, null, `${id}: a machine status carries no assignee`);
      assert.equal(t.outcome, outcome, `${id}: How It Ended`);
      const [marker, ...more] = repliesOn(t, answerId);
      assert.equal(more.length, 0, `${id}: one marker`);
      assert.match(marker.body, /^\[bus-relay-handback-done\] /);
      assert.match(marker.body, /\n\[machine\]/, 'stamped as a loop\'s note');
      assert.match(marker.body, /\(Automatic — relay, Nov 29, 2026, 4:31 AM MST\.\)/, 'the time Dane reads is Mountain time');
      assert.doesNotMatch(marker.body, /\d{4}-\d\d-\d\dT/, 'no raw UTC time');
      assert.equal(t.comments.filter((x) => x.parent == null && x.author === RELAY_SEAT).length, 0, `${id}: no top-level note`);
    }
    assert.deepEqual(writes(), [], 'gh is only read: no merge, no close, nothing on GitHub');

    const before = fake.writes().length;
    const again = await run(['relay'], fake, gh);
    assert.equal(again.code, 0, again.err.join('\n'));
    assert.equal(fake.writes().length, before, 'the second pass wrote nothing');
  } finally { await fake.close(); }
});

test('a reply older than the newest card does nothing, and neither does a spent answer, a hold or a ticket with no card', async () => {
  const hold = c(44, `HELD BY HAND — Dane is working this ticket in his own session.\n\n${MACHINE}`, 6);
  const fake = await fakeTracker([
    ticket(1, 'needs your input', [his(11, 'go with (a)', 3), card(12, 5)]),
    ticket(2, 'needs your input', [card(21, 2), his(22, 'a', 3), card(23, 5)]),
    ticket(3, 'needs your input', [card(31), his(32, 'go'), doneUnder(33, 32)]),
    ticket(4, 'needs your input', [card(41), hold, his(42, 'go')]),
    ticket(5, 'needs your input', [his(51, 'go')]),
  ]);
  const { gh, calls } = fakeGh({});
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-1').outcome, 'waiting');
    assert.equal(lineFor(r.out, 'WC-1').detail, 'waiting on Dane: no reply of his is newer than the question card "Ticket 1"');
    assert.equal(lineFor(r.out, 'WC-2').outcome, 'waiting');
    assert.equal(lineFor(r.out, 'WC-3').outcome, 'handled');
    assert.equal(lineFor(r.out, 'WC-4').outcome, 'held');
    assert.equal(lineFor(r.out, 'WC-5').outcome, 'no-card');
    assert.deepEqual(fake.writes(), [], 'nothing written');
    assert.deepEqual(calls, [], 'GitHub not asked');
    for (const n of [1, 2, 3, 4, 5]) assert.equal(fake.ticket(`WC-${n}`).status, 'needs your input');
  } finally { await fake.close(); }
});

test('a PR GitHub cannot read moves nothing and exits 1', async () => {
  const fake = await fakeTracker([ticket(1, 'needs your input', [prOpened(11, 7), card(12), his(13, 'go')])]);
  const { gh } = fakeGh({ 7: { fail: 'HTTP 502' } });
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 1);
    assert.equal(lineFor(r.out, 'WC-1').outcome, 'unchecked');
    assert.match(r.err.join('\n'), /UNCHECKED — 1 step\(s\) failed[\s\S]*WC-1: Dane answered, but PR #7 is on this ticket's trail but its state could not be read \(HTTP 502\)/);
    assert.deepEqual(fake.writes(), []);
  } finally { await fake.close(); }
});

test('a move that fails is said once under his answer and retried by the next pass', async () => {
  const fake = await fakeTracker([ticket(1, 'needs your input', [card(11), his(12, 'go')])], { refuse: { move: true } });
  const { gh } = fakeGh({});
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 1);
    assert.equal(lineFor(r.out, 'WC-1').outcome, 'unchecked');
    assert.match(r.err.join('\n'), /WC-1: Dane answered, but the move to "Queued" FAILED \(.*move refused\) — still in "Needs your input"; the next pass reads it again and tries again/);
    let notes = repliesOn(fake.ticket('WC-1'), 12);
    assert.equal(notes.length, 1);
    assert.match(notes[0].body, /^\[bus-relay-handback\] Your answer was read, but returning this ticket to "Queued" FAILED/);
    assert.match(notes[0].body, /\(Automatic — relay, Nov 29, 2026, 4:31 AM MST\.\)/, 'Mountain time');

    const again = await run(['relay'], fake, gh);
    assert.equal(again.code, 1);
    notes = repliesOn(fake.ticket('WC-1'), 12);
    assert.equal(notes.length, 1, 'the failure is said once, not every pass');

    fake.refuse.move = false;
    const third = await run(['relay'], fake, gh);
    assert.equal(third.code, 0, third.err.join('\n'));
    assert.equal(lineFor(third.out, 'WC-1').outcome, 'handed-back');
    assert.equal(fake.ticket('WC-1').status, 'queued');
  } finally { await fake.close(); }
});

test('a move the tracker takes but that reads back as another status: said once, exit 1', async () => {
  const fake = await fakeTracker([ticket(1, 'needs your input', [card(11), his(12, 'go')])], { moveSticksAs: 'building' });
  const { gh } = fakeGh({});
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 1);
    assert.match(r.err.join('\n'), /the move to "Queued" was accepted but the ticket reads back as "building" — a session must look/);
    const [note] = repliesOn(fake.ticket('WC-1'), 12);
    assert.match(note.body, /did not stick: it reads back as "building"/);
  } finally { await fake.close(); }
});

test('a move the tracker takes whose read-back fails once is read again, and counts as moved', async () => {
  const fake = await fakeTracker([ticket(1, 'needs your input', [card(11), his(12, 'go')])], { readBackFails: 1 });
  const { gh } = fakeGh({});
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-1').outcome, 'handed-back');
    assert.equal(fake.ticket('WC-1').status, 'queued');
    assert.equal(repliesOn(fake.ticket('WC-1'), 12).length, 1, 'the done marker, nothing else');
  } finally { await fake.close(); }
});

test('a move the tracker takes but that cannot be read back twice is unknown, never "still in Needs your input": exit 1', async () => {
  const fake = await fakeTracker([
    ticket(1, 'needs your input', [card(11), his(12, 'go')]),
    ticket(2, 'ready to launch', [prOpened(21, 3), card(22, 5, 'Close'), his(23, 'close it')]),
  ], { readBackFails: 2 });
  const { gh } = fakeGh({ 3: { state: 'MERGED' } });
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 1);
    const err = r.err.join('\n');
    assert.match(err, /WC-1: Dane answered; the move was accepted, but the ticket could not be read back \(.*\), so whether it is now "Queued" is unknown — a session must look, no later pass will retry/);
    assert.match(err, /WC-2: Dane said to close it; the move was accepted, but the ticket could not be read back \(.*\), so whether it is now "Live" is unknown — a session must look/);
    assert.doesNotMatch(err, /still in "Needs your input"|tries again/, 'no retry is promised');
    assert.equal(lineFor(r.out, 'WC-1').outcome, 'unchecked');
    assert.equal(lineFor(r.out, 'WC-2').outcome, 'unchecked');
    assert.equal(fake.ticket('WC-1').status, 'queued', 'the move did land');
    assert.deepEqual(repliesOn(fake.ticket('WC-1'), 12), [], 'no note under his answer claims it is still his');
    assert.deepEqual(repliesOn(fake.ticket('WC-2'), 23), []);
  } finally { await fake.close(); }
});

test('a dry run prints the hand-back and the close it would make, and writes nothing', async () => {
  const fake = await fakeTracker([
    ticket(1, 'needs your input', [prOpened(11, 2), card(12), his(13, 'go')]),
    ticket(2, 'ready to launch', [prOpened(21, 3), card(22, 5, 'Close'), his(23, 'close it')]),
    ticket(3, 'ready to launch', [prOpened(31, 4), card(32, 5, 'Close'), his(33, 'close it')]),
  ]);
  const { gh, writes } = fakeGh({ 2: { state: 'OPEN' }, 3: { state: 'MERGED' }, 4: { state: 'OPEN' } });
  try {
    const r = await run(['relay', '--dry-run'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-1').line, 'WC-1\tneeds your input\twould-hand-back\t-> "Rework" on Dane\'s comment 13: PR #2 is still open — the branch behind it is the work "Ticket 1"');
    assert.equal(lineFor(r.out, 'WC-2').line, 'WC-2\tready to launch\twould-close\t-> "Live" on Dane\'s comment 23: your answer says to close it, and its own PR #3 is merged "Ticket 2"');
    assert.equal(lineFor(r.out, 'WC-3').line, 'WC-3\tready to launch\twould-refuse-close\tits own PR #4 is still open, so its work is not live yet "Ticket 3"');
    assert.deepEqual(fake.writes(), [], 'a dry run writes nothing');
    assert.deepEqual(writes(), []);
  } finally { await fake.close(); }
});

// ── His close word on Ready to launch, for real ─────────────────────────────

test('his close word closes a Ready to launch ticket whose work is merged: Live, How It Ended done, his word spent', async () => {
  const catchUp = '## What is wrong\n\nx\n\n## The branch\n\n- PR: https://github.com/o/r/pull/50\n- Branch: `b`\n\n## Scope\n\ny';
  const fake = await fakeTracker([
    ticket(1, 'ready to launch', [prOpened(11, 3), card(12, 5, 'Close'), his(13, 'close it')]),
    ticket(2, 'ready to launch', [card(22, 5, 'Close'), his(23, 'Close')], { description: catchUp }),
  ]);
  const { gh, writes } = fakeGh({ 3: { state: 'MERGED' }, 50: { state: 'MERGED' } });
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-1').line, 'WC-1\tready to launch\tclosed\t-> "Live" on Dane\'s comment 13, reply verified: your answer says to close it, and its own PR #3 is merged "Ticket 1"');
    assert.equal(lineFor(r.out, 'WC-2').detail, '-> "Live" on Dane\'s comment 23, reply verified: your answer says to close it, and PR #50, the pull request this ticket was filed to unstick, is merged "Ticket 2"');
    for (const [id, answer] of [['WC-1', 13], ['WC-2', 23]]) {
      const t = fake.ticket(id);
      assert.equal(t.status, 'live');
      assert.equal(t.assignee, null);
      assert.equal(t.outcome, 'done');
      assert.match(repliesOn(t, answer)[0].body, /^\[bus-relay-handback-done\] Your answer was read and this ticket was closed \(moved to "Live"\)/);
    }
    assert.deepEqual(writes(), [], 'nothing merged or touched on GitHub');
    const before = fake.writes().length;
    const again = await run(['relay'], fake, gh);
    assert.equal(again.code, 0);
    assert.equal(fake.writes().length, before);
  } finally { await fake.close(); }
});

test('his close word on unmerged work is refused once under his word, then quiet; it closes on the pass after the merge', async () => {
  const fake = await fakeTracker([
    ticket(1, 'ready to launch', [prOpened(11, 3), card(12, 5, 'Close'), his(13, 'close it')]),
    ticket(2, 'ready to launch', [card(22, 5, 'Close'), his(23, 'close it')]),
  ]);
  const prs = { 3: { state: 'OPEN' } };
  const { gh, writes } = fakeGh(prs);
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-1').line, 'WC-1\tready to launch\tclose-refused\tits own PR #3 is still open, so its work is not live yet — said under Dane\'s comment 13 "Ticket 1"');
    assert.equal(lineFor(r.out, 'WC-2').outcome, 'close-refused');
    const [said] = repliesOn(fake.ticket('WC-1'), 13);
    assert.match(said.body, /^\[bus-relay-close-refused\] Not closed yet: its own PR #3 is still open, so its work is not live yet\.\n\nThis ticket stays where it is\. Your close word still stands/);
    assert.match(repliesOn(fake.ticket('WC-2'), 23)[0].body, /No merge is coming/);
    assert.match(said.body, /\(Automatic — relay, Nov 29, 2026, 4:31 AM MST\.\)/, 'Mountain time');
    assert.equal(fake.ticket('WC-1').status, 'ready to launch');

    const before = fake.writes().length;
    const quiet = await run(['relay'], fake, gh);
    assert.equal(quiet.code, 0);
    assert.equal(lineFor(quiet.out, 'WC-1').outcome, 'close-refused-quiet');
    assert.equal(fake.writes().length, before, 'already said: nothing written');

    prs[3].state = 'MERGED';
    const after = await run(['relay'], fake, gh);
    assert.equal(after.code, 0, after.err.join('\n'));
    assert.equal(lineFor(after.out, 'WC-1').outcome, 'closed');
    assert.equal(fake.ticket('WC-1').status, 'live');
    assert.deepEqual(writes(), []);
  } finally { await fake.close(); }
});

test('a close word older than the newest card does nothing; the merge step decides as before', async () => {
  const fake = await fakeTracker([ticket(1, 'ready to launch', [his(11, 'close it', 3), card(12, 5, 'Close')])]);
  const { gh } = fakeGh({});
  try {
    const r = await run(['relay'], fake, gh);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(lineFor(r.out, 'WC-1').line, 'WC-1\tready to launch\tnothing\tno unhandled merge command from the operator "Ticket 1"');
    assert.deepEqual(fake.writes(), []);
  } finally { await fake.close(); }
});
