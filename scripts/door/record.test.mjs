/**
 * `pr-opened` and `verdict` on WaveCenter's own door (WC-284), against a
 * fake tracker: a local HTTP server that keeps one ticket the way the real
 * tracker does (a status, comments), records every request, and can be told
 * to drop a comment (answer success, keep nothing) so the read-back is what
 * catches it. GitHub is a stand-in `prView`, so no test reaches `gh`.
 *
 * Each test pins the exact comment posted to `prOpenedText` /
 * `verdictText` plus the machine line, and reads it back with the door's
 * own readers. That today's door reads those same lines (`get`'s `pr:` and
 * `rounds:` lines, the Ready-to-launch gate, the relay, the Reporting
 * count) is proven in scripts/lib/doorRecordCompat.test.mjs, outside this
 * folder, which never names the old copy.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { runDoorCommand } from './commands.mjs';
import { readHumanHours, readPr, readReviewedCommit, reviewedCommitOf, bodyNamesTicket, prOpenedText, verdictText, recordedHours } from './record.mjs';
import { MACHINE_LINE } from './write.mjs';
import { recordedPr, sendBacks, trailOf } from './read.mjs';
import { reviewGate } from './waiting.mjs';

const TOKEN = 'fake-token-never-printed-284a';
const MACHINE = 25;
const PAGE = 'http://mac-mini.local:4180';
const TICKET_LINE = `Ticket: ${PAGE}/t/WC-7`;

async function fakeTracker({ ticket, drop = null, refuse = false } = {}) {
  const t = { version: 1, comments: [], tags: [], assignee: null, ...structuredClone(ticket) };
  const requests = [];
  let nextComment = 700;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      requests.push({ method: req.method, url: req.url, body });
      const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized', message: 'no such token.' });
      const m = /^\/tickets\/([A-Z]+-\d+)(\/comments)?$/.exec(req.url);
      if (!m || m[1] !== t.id) return send(404, { error: 'not-found', message: `no ticket ${m?.[1]}.` });
      if (req.method === 'GET' && !m[2]) return send(200, t);
      if (refuse) return send(500, { error: 'boom', message: 'the store is down.' });
      if (req.method === 'POST' && m[2]) {
        nextComment += 1;
        const c = { id: nextComment, ticket: t.id, parent: null, author: MACHINE, body: body.body, createdAt: new Date(Date.UTC(2026, 10, 29, 12, 0, nextComment - 700)).toISOString() };
        if (drop !== 'comment') { t.comments.push(c); t.version += 1; }
        return send(201, c);
      }
      return send(405, { error: 'method' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, ticket: t, close: () => new Promise((r) => server.close(r)) };
}

const writes = (fake) => fake.requests.filter((q) => q.method !== 'GET');

/** A stand-in for `gh pr view`: the body each PR number has, and every call made. */
function github(bodies) {
  const calls = [];
  const prView = (repo, number) => {
    calls.push({ repo, number });
    if (!(number in bodies)) return { ok: false, problem: 'no pull requests found' };
    return { ok: true, body: bodies[number], url: `https://github.com/${repo}/pull/${number}` };
  };
  return { prView, calls };
}

async function run(argv, fake, { stdin, prView } = {}) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), stdin, prView,
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: PAGE, prefix: 'WC', project: 'wavecenter', githubRepo: 'o/r' },
  });
  const all = [...out, ...err].join('\n');
  assert.ok(!all.includes(TOKEN), 'the token is never printed');
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const trail = (ticket) => trailOf(ticket);

const WC7 = { id: 'WC-7', project: 'wavecenter', name: 'A ticket with a PR', status: 'building' };
const WHY = 'Why that estimate: one new module with tests\n';

// ── the small readers ───────────────────────────────────────────────────────

test('readHumanHours takes whole or half hours above 0 and up to 200, and nothing else', () => {
  for (const ok of ['1', '0.5', '6', '2.5', '200']) assert.equal(readHumanHours(ok).hours, Number(ok), ok);
  for (const bad of ['0', '-1', '250', '200.5', '1.3', 'six', '', '1e2']) assert.ok(readHumanHours(bad).problem, bad);
});

test('readPr takes a pull-request address or a bare number in the repo given', () => {
  assert.deepEqual(readPr('https://github.com/a/b/pull/12', null), { repo: 'a/b', number: 12, url: 'https://github.com/a/b/pull/12' });
  assert.deepEqual(readPr('12', 'o/r'), { repo: 'o/r', number: 12, url: 'https://github.com/o/r/pull/12' });
  assert.match(readPr('12', null).problem, /--repo owner\/name is needed/);
  assert.match(readPr('nope', 'o/r').problem, /neither a GitHub pull-request URL nor a number/);
});

test('bodyNamesTicket reads the page and API links on the tracker port, any host, and never WC-7 as WC-70', () => {
  assert.ok(bodyNamesTicket(TICKET_LINE, 'WC-7', PAGE));
  assert.ok(bodyNamesTicket('Ticket: http://127.0.0.1:4180/tickets/WC-7', 'WC-7', PAGE));
  assert.ok(!bodyNamesTicket(`Ticket: ${PAGE}/t/WC-70`, 'WC-7', PAGE));
  assert.ok(!bodyNamesTicket('Ticket: http://mac-mini.local:9999/t/WC-7', 'WC-7', PAGE));
  assert.ok(!bodyNamesTicket('no link here', 'WC-7', PAGE));
});

test('the written lines are today\'s, byte for byte', () => {
  assert.equal(prOpenedText('https://github.com/o/r/pull/7', 'Why that estimate: x', { humanHours: 2.5 }),
    'PR opened: https://github.com/o/r/pull/7\nHuman-hours estimate: 2.5\n\nWhy that estimate: x');
  assert.equal(prOpenedText('https://github.com/o/r/pull/7'), 'PR opened: https://github.com/o/r/pull/7');
  assert.equal(verdictText(true, 'all good'), 'REVIEW: PASSED — all good');
  assert.equal(verdictText(true, ''), 'REVIEW: PASSED');
  assert.equal(verdictText(false, 'the test is missing'), 'REVIEW: sent back to Rework — the test is missing');
});

// ── pr-opened ───────────────────────────────────────────────────────────────

test('pr-opened refuses a PR body with no link to its ticket, prints the exact line, writes nothing (exit 4)', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  const gh = github({ 12: `Summary.\n\nTicket: ${PAGE}/t/WC-70\n` });
  try {
    const r = await run(['pr-opened', '--task', 'WC-7', '--pr', '12', '--human-hours', '3', '--body-file', '-'], fake, { stdin: WHY, prView: gh.prView });
    assert.equal(r.code, 4, r.err);
    assert.match(r.err, /PR #12 has no link back to this ticket in its body, so nothing was written\./);
    assert.ok(r.err.includes(`  ${TICKET_LINE}`), r.err);
    assert.equal(writes(fake).length, 0);
    assert.equal(fake.ticket.comments.length, 0);
  } finally { await fake.close(); }
});

test('pr-opened --human-hours 0, 250 and 1.3 each exit 2 and ask nothing of the tracker or GitHub', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  const gh = github({ 1: TICKET_LINE });
  try {
    for (const h of ['0', '250', '1.3']) {
      const r = await run(['pr-opened', '--task', 'WC-7', '--pr', '1', '--human-hours', h, '--body-file', '-'], fake, { stdin: '', prView: gh.prView });
      assert.equal(r.code, 2, `${h}: ${r.err}`);
      assert.match(r.err, /^--human-hours: .*\. Nothing was written\.$/m);
    }
    assert.equal(fake.requests.length, 0);
    assert.equal(gh.calls.length, 0);
  } finally { await fake.close(); }
});

test('pr-opened records the PR and estimate, prints today\'s lines, and today\'s readers read them back', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  const gh = github({ 12: `Summary.\n\n${TICKET_LINE}\n` });
  try {
    const r = await run(['pr-opened', '--task', 'wc-7', '--pr', 'https://github.com/o/r/pull/12', '--human-hours', '2.5', '--body-file', '-'], fake, { stdin: WHY, prView: gh.prView });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, [
      'Task WC-7: PR #12 recorded (https://github.com/o/r/pull/12), read back and parsed by the gate\'s own reader.',
      'Task WC-7: human-hours estimate 2.5 recorded and read back.',
    ].join('\n'));
    assert.deepEqual(gh.calls, [{ repo: 'o/r', number: 12 }]);
    const posted = writes(fake);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].body.body, `PR opened: https://github.com/o/r/pull/12\nHuman-hours estimate: 2.5\n\nWhy that estimate: one new module with tests\n\n${MACHINE_LINE}`);

    const t = trail(fake.ticket);
    assert.equal(recordedPr(t).number, 12);
    assert.equal(recordedPr(t).url, 'https://github.com/o/r/pull/12');
    assert.equal(recordedHours(t), 2.5);
  } finally { await fake.close(); }
});

test('pr-opened with a bare number uses WaveCenter\'s own repository; with no --human-hours writes no estimate', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  const gh = github({ 5: TICKET_LINE });
  try {
    const r = await run(['pr-opened', '--task', 'WC-7', '--pr', '5'], fake, { prView: gh.prView });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Task WC-7: PR #5 recorded (https://github.com/o/r/pull/5), read back and parsed by the gate\'s own reader.');
    assert.equal(writes(fake)[0].body.body, `PR opened: https://github.com/o/r/pull/5\n\n${MACHINE_LINE}`);
    assert.equal(recordedHours(trail(fake.ticket)), null);
  } finally { await fake.close(); }
});

test('pr-opened --if-missing writes nothing when the same PR is already recorded', async () => {
  const fake = await fakeTracker({ ticket: { ...WC7, comments: [{ id: 1, parent: null, body: 'PR opened: https://github.com/o/r/pull/12', createdAt: '2026-11-29T10:00:00Z' }] } });
  const gh = github({ 12: TICKET_LINE });
  try {
    const r = await run(['pr-opened', '--task', 'WC-7', '--pr', '12', '--if-missing'], fake, { prView: gh.prView });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Task WC-7: PR #12 is already recorded — nothing written.');
    assert.equal(writes(fake).length, 0);
  } finally { await fake.close(); }
});

test('pr-opened exits 1 when the comment is answered but never kept, or the tracker refuses it', async () => {
  for (const opts of [{ drop: 'comment' }, { refuse: true }]) {
    const fake = await fakeTracker({ ticket: WC7, ...opts });
    const gh = github({ 12: TICKET_LINE });
    try {
      const r = await run(['pr-opened', '--task', 'WC-7', '--pr', '12', '--human-hours', '1'], fake, { prView: gh.prView });
      assert.equal(r.code, 1, JSON.stringify(opts));
      assert.match(r.err, opts.drop ? /The "PR opened" trail did NOT land/ : /NOT recorded: the "PR opened" line on WC-7/);
      assert.doesNotMatch(r.out, /recorded \(/);
    } finally { await fake.close(); }
  }
});

test('pr-opened exits 1 and writes nothing when GitHub cannot be read', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    const r = await run(['pr-opened', '--task', 'WC-7', '--pr', '99'], fake, { prView: github({}).prView });
    assert.equal(r.code, 1);
    assert.match(r.err, /Could not read PR #99 from o\/r: no pull requests found/);
    assert.match(r.err, /Nothing was written\./);
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('pr-opened usage mistakes exit 2 and ask nothing', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    for (const argv of [['pr-opened', '--pr', '1'], ['pr-opened', '--task', 'WC-7'], ['pr-opened', '--task', 'WC-7', '--pr', 'nope'], ['pr-opened', '--task', 'SP-7', '--pr', '1']]) {
      const r = await run(argv, fake, { prView: github({ 1: TICKET_LINE }).prView });
      assert.equal(r.code, 2, argv.join(' '));
    }
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

// ── verdict ─────────────────────────────────────────────────────────────────

const IN_REVIEW = { ...WC7, status: 'in review', comments: [{ id: 1, parent: null, body: 'PR opened: https://github.com/o/r/pull/12', createdAt: '2026-11-29T10:00:00Z' }] };

const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
/** A stand-in for `gh pr view` that answers the PR's head commit. */
const headAt = (head) => (repo, number) => ({ ok: true, body: '', url: `https://github.com/${repo}/pull/${number}`, head });
const passArgs = (...more) => ['verdict', '--task', 'WC-7', '--pass', '--if-status', 'In review', ...more];

const sendBack = (id, why, minute) => ({ id, parent: null, body: `REVIEW: sent back to Rework — ${why}\n\n${MACHINE_LINE}`, createdAt: `2026-11-29T10:${String(minute).padStart(2, '0')}:00Z` });

test('verdict needs exactly one of --pass and --fail, and --if-status unless --no-guard', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    let r = await run(['verdict', '--task', 'WC-7', '--if-status', 'In review'], fake);
    assert.equal(r.code, 2);
    assert.equal(r.err, 'verdict needs --task <id> and exactly one of --pass or --fail.');
    r = await run(['verdict', '--task', 'WC-7', '--pass', '--fail', '--if-status', 'In review'], fake);
    assert.equal(r.code, 2);
    r = await run(['verdict', '--task', 'WC-7', '--pass'], fake);
    assert.equal(r.code, 2);
    assert.match(r.err, /verdict needs --if-status "<the status you claimed>" — normally --if-status "In review"\./);
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('verdict --pass records the PASS, prints today\'s line, and today\'s gate reads it as a pass', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    const r = await run(passArgs('--commit', HEAD, '--body-file', '-'), fake, { stdin: 'verify green, screen checked\n', prView: headAt(HEAD) });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Task WC-7: verdict PASSED recorded as comment 701, verified through the Ready-to-launch gate itself.');
    assert.equal(writes(fake)[0].body.body, `REVIEW: PASSED — verify green, screen checked\n\nReviewed commit: ${HEAD}\n\n${MACHINE_LINE}`);
    assert.equal(reviewedCommitOf(trail(fake.ticket).at(-1).body), HEAD);
    assert.equal(fake.ticket.status, 'in review', 'verdict records only; the review pass moves the ticket with ask');
    assert.equal(reviewGate(trail(fake.ticket)).ok, true);
  } finally { await fake.close(); }
});

test('verdict --fail needs a reason, then records round 1 and names the Rework move', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    let r = await run(['verdict', '--task', 'WC-7', '--fail', '--if-status', 'In review'], fake);
    assert.equal(r.code, 2);
    assert.match(r.err, /NOTHING WRITTEN: a send-back needs a reason/);
    assert.equal(writes(fake).length, 0);

    r = await run(['verdict', '--task', 'WC-7', '--fail', '--if-status', 'In review', '--body-file', '-'], fake, { stdin: 'the test for 1.3 hours is missing\nmore detail' });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, [
      'Task WC-7: verdict sent back (round 1) recorded as comment 701, verified through the Ready-to-launch gate itself.',
      'Next: npm run wavecenter -- status --task WC-7 --status Rework --if-status "In review"',
    ].join('\n'));
    assert.equal(sendBacks(trail(fake.ticket)), 1);
    assert.equal(reviewGate(trail(fake.ticket)).ok, false);
  } finally { await fake.close(); }
});

test('verdict after an earlier PASS: a send-back makes the newest verdict a send-back', async () => {
  const passed = { id: 2, parent: null, body: 'REVIEW: PASSED — fine', createdAt: '2026-11-29T10:05:00Z' };
  const fake = await fakeTracker({ ticket: { ...IN_REVIEW, comments: [...IN_REVIEW.comments, passed] } });
  try {
    const r = await run(['verdict', '--task', 'WC-7', '--fail', '--if-status', 'In review', '--body-file', '-'], fake, { stdin: 'main moved: conflict' });
    assert.equal(r.code, 0, r.err);
    assert.equal(reviewGate(trail(fake.ticket)).ok, false);
  } finally { await fake.close(); }
});

test('verdict --if-status guards the write: a ticket that moved exits 3 and writes nothing', async () => {
  const fake = await fakeTracker({ ticket: { ...IN_REVIEW, status: 'rework' } });
  try {
    const r = await run(['verdict', '--task', 'WC-7', '--pass', '--if-status', 'In review'], fake);
    assert.equal(r.code, 3);
    assert.match(r.err, /NOTHING WRITTEN: expected "In review", the ticket is now "rework"\. It moved while you were reviewing\./);
    assert.equal(writes(fake).length, 0);
  } finally { await fake.close(); }
});

test('verdict refuses a fourth send-back (exit 3) and lists the rounds, unless --fourth-round-anyway', async () => {
  const three = [sendBack(2, 'one', 1), sendBack(3, 'two', 2), sendBack(4, 'three', 3)];
  const fake = await fakeTracker({ ticket: { ...IN_REVIEW, comments: [...IN_REVIEW.comments, ...three] } });
  try {
    let r = await run(['verdict', '--task', 'WC-7', '--fail', '--if-status', 'In review', '--body-file', '-'], fake, { stdin: 'four' });
    assert.equal(r.code, 3);
    assert.match(r.err, /this would be send-back round 4, and the loop escalates at 4/);
    assert.match(r.err, /round 1: one\n {2}round 2: two\n {2}round 3: three/);
    assert.match(r.err, /npm run wavecenter -- ask --task WC-7 --status "Needs your input" --body-file -/);
    assert.equal(writes(fake).length, 0);

    r = await run(['verdict', '--task', 'WC-7', '--fail', '--if-status', 'In review', '--fourth-round-anyway', '--body-file', '-'], fake, { stdin: 'four' });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /sent back \(round 4\)/);
    assert.equal(sendBacks(trail(fake.ticket)), 4);
  } finally { await fake.close(); }
});

test('verdict on round 3 warns that the next send-back goes to Dane', async () => {
  const two = [sendBack(2, 'one', 1), sendBack(3, 'two', 2)];
  const fake = await fakeTracker({ ticket: { ...IN_REVIEW, comments: [...IN_REVIEW.comments, ...two] } });
  try {
    const r = await run(['verdict', '--task', 'WC-7', '--fail', '--if-status', 'In review', '--body-file', '-'], fake, { stdin: 'three' });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /NOTE: a further send-back would be round 4 — the loop escalates to Dane at 4\./);
  } finally { await fake.close(); }
});

test('verdict exits 1 when the comment is answered but never kept', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW, drop: 'comment' });
  try {
    const r = await run(passArgs('--commit', HEAD), fake, { prView: headAt(HEAD) });
    assert.equal(r.code, 1);
    assert.match(r.err, /The verdict did NOT land: comment 701 is not on WC-7/);
  } finally { await fake.close(); }
});

// ── verdict --commit (WC-355) ───────────────────────────────────────────────

test('readReviewedCommit takes exactly 40 hex characters and lower-cases them', () => {
  assert.deepEqual(readReviewedCommit(` ${'A'.repeat(40)} `), { commit: HEAD });
  for (const bad of ['', 'abc123', 'g'.repeat(40), 'a'.repeat(39), 'a'.repeat(41)]) assert.match(readReviewedCommit(bad).problem, /not a 40-character commit id/);
});

test('verdict --pass with no --commit on a ticket with a PR is refused (exit 2), with the exact command', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    const r = await run(passArgs('--body-file', '-'), fake, { stdin: 'fine', prView: headAt(HEAD) });
    assert.equal(r.code, 2);
    assert.match(r.err, /a PASS on WC-7 \(PR #12\) must name the commit it reviewed/);
    assert.match(r.err, /npm run wavecenter -- verdict --task WC-7 --pass --if-status "In review" --commit "\$\(git rev-parse origin\/<pr-branch>\)" --body-file -/);
    assert.equal(writes(fake).length, 0);
  } finally { await fake.close(); }
});

test('verdict --commit that is not 40 hex is refused (exit 2) before anything is asked', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    const r = await run(passArgs('--commit', 'abc123'), fake);
    assert.equal(r.code, 2);
    assert.match(r.err, /--commit: "abc123" is not a 40-character commit id/);
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('verdict with a hand-written "Reviewed commit:" line is refused with or without --commit (exit 2)', async () => {
  for (const args of [passArgs('--body-file', '-'), ['verdict', '--task', 'WC-7', '--fail', '--if-status', 'In review', '--body-file', '-']]) {
    const fake = await fakeTracker({ ticket: IN_REVIEW });
    try {
      const r = await run(args, fake, { stdin: `ok\nReviewed commit: ${OTHER}\n`, prView: headAt(HEAD) });
      assert.equal(r.code, 2);
      assert.match(r.err, /has its own "Reviewed commit:" line/);
      assert.equal(fake.requests.length, 0);
    } finally { await fake.close(); }
  }
});

test('a bad --commit id points at the PR branch, not the worktree HEAD', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    const r = await run(passArgs('--commit', 'abc', '--body-file', '-'), fake, { stdin: 'ok\n', prView: headAt(HEAD) });
    assert.equal(r.code, 2);
    assert.match(r.err, /origin\/<pr-branch>/);
    assert.doesNotMatch(r.err, /rev-parse HEAD/);
  } finally { await fake.close(); }
});

test('verdict --commit with a note that has its own "Reviewed commit:" line is refused (exit 2)', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    const r = await run(passArgs('--commit', HEAD, '--body-file', '-'), fake, { stdin: `ok\nReviewed commit: ${OTHER}\n`, prView: headAt(HEAD) });
    assert.equal(r.code, 2);
    assert.match(r.err, /has its own "Reviewed commit:" line/);
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('verdict --commit that is not the PR head is refused (exit 3): something was pushed after the review', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    const r = await run(passArgs('--commit', HEAD), fake, { prView: headAt(OTHER) });
    assert.equal(r.code, 3);
    assert.match(r.err, new RegExp(`PR #12 is now at ${OTHER}, not the ${HEAD} you reviewed`));
    assert.equal(writes(fake).length, 0);
  } finally { await fake.close(); }
});

test('verdict --commit when GitHub cannot answer is exit 1 and writes nothing', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    let r = await run(passArgs('--commit', HEAD), fake, { prView: () => ({ ok: false, problem: 'no network' }) });
    assert.equal(r.code, 1);
    assert.match(r.err, /Could not read PR #12 from GitHub to check the commit: no network\. Nothing was written\./);
    r = await run(passArgs('--commit', HEAD), fake, { prView: headAt(null) });
    assert.equal(r.code, 1);
    assert.equal(writes(fake).length, 0);
  } finally { await fake.close(); }
});

test('verdict --commit on a ticket with no recorded PR is refused (exit 2); a PASS there needs none', async () => {
  const fake = await fakeTracker({ ticket: { ...IN_REVIEW, comments: [] } });
  try {
    let r = await run(passArgs('--commit', HEAD), fake, { prView: headAt(HEAD) });
    assert.equal(r.code, 2);
    assert.match(r.err, /has no recorded pull request/);
    assert.equal(writes(fake).length, 0);
    r = await run(passArgs(), fake);
    assert.equal(r.code, 0, r.err);
    assert.doesNotMatch(writes(fake)[0].body.body, /Reviewed commit/);
  } finally { await fake.close(); }
});

test('verdict --pass on a ticket read back with no comments is exit 1 and writes nothing', async () => {
  const fake = await fakeTracker({ ticket: { ...IN_REVIEW, comments: undefined } });
  try {
    for (const args of [passArgs(), passArgs('--commit', HEAD)]) {
      const r = await run(args, fake, { prView: headAt(HEAD) });
      assert.equal(r.code, 1);
      assert.match(r.err, /came back without its comments/);
    }
    assert.equal(writes(fake).length, 0);
  } finally { await fake.close(); }
});

test('verdict --fail is unchanged and refuses --commit (exit 2)', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    let r = await run(['verdict', '--task', 'WC-7', '--fail', '--if-status', 'In review', '--commit', HEAD, '--body-file', '-'], fake, { stdin: 'no' });
    assert.equal(r.code, 2);
    assert.equal(writes(fake).length, 0);
    r = await run(['verdict', '--task', 'WC-7', '--fail', '--if-status', 'In review', '--body-file', '-'], fake, { stdin: 'no' });
    assert.equal(r.code, 0, r.err);
    assert.doesNotMatch(writes(fake)[0].body.body, /Reviewed commit/);
  } finally { await fake.close(); }
});

test('the PASS with its commit is what the relay reads: a line starting "Reviewed commit:" and 40 hex', async () => {
  const fake = await fakeTracker({ ticket: IN_REVIEW });
  try {
    const r = await run(passArgs('--commit', HEAD, '--body-file', '-'), fake, { stdin: 'verify green', prView: headAt(HEAD) });
    assert.equal(r.code, 0, r.err);
    const body = trail(fake.ticket).at(-1).body;
    assert.match(body, new RegExp(`^Reviewed commit:\\s*${HEAD}`, 'm'));
    assert.match(body, /^REVIEW: PASSED — verify green/);
  } finally { await fake.close(); }
});
