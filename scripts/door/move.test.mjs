/**
 * `status` and `ask` on WaveCenter's own door (WC-283), against a fake
 * tracker: a local HTTP server that keeps one ticket the way the real
 * tracker does (a status, one assignee, comments, the `ifStatus` guard
 * answering 409), records every request, and can be told to drop a write
 * (answer success, keep nothing) so the read-back is what catches it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDoorCommand } from './commands.mjs';
import { SETTLE_REPLY_LINE } from '../lib/mergeWords.mjs';
import { checkCard, countWords, readMove, renderCard, cardLanded } from './card.mjs';
import { MACHINE_LINE } from './write.mjs';

const TOKEN = 'fake-token-never-printed-83c1';
const DANE = 1;
const MACHINE = 25;

/**
 * `drop`: 'status' | 'assignee' | 'comment' answers success and keeps nothing.
 * `refuse`: HTTP 500 on every write. `raceStatus`: the first guarded write is
 * refused as moved (409), as when another loop moves the ticket between the
 * read and the write.
 */
async function fakeTracker({ ticket, drop = null, refuse = false, raceStatus = false } = {}) {
  const t = { version: 1, comments: [], tags: [], assignee: null, ...structuredClone(ticket) };
  const requests = [];
  let nextComment = 500;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      requests.push({ method: req.method, url: req.url, body });
      const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized', message: 'no such token.' });
      const actor = /^\/actors\/(\d+)$/.exec(req.url);
      if (actor) return send(200, { id: Number(actor[1]), kind: Number(actor[1]) === DANE ? 'operator' : 'machine', name: Number(actor[1]) === DANE ? 'Dane' : 'loop-build' });
      const m = /^\/tickets\/([A-Z]+-\d+)(\/comments)?$/.exec(req.url);
      if (!m || m[1] !== t.id) return send(404, { error: 'not-found', message: `no ticket ${m?.[1]}.` });
      if (req.method === 'GET' && !m[2]) return send(200, t);
      if (refuse) return send(500, { error: 'boom', message: 'the store is down.' });
      if (req.method === 'POST' && m[2]) {
        const c = { id: nextComment++, ticket: t.id, parent: null, author: MACHINE, body: body.body, createdAt: new Date(Date.now() + nextComment).toISOString() };
        if (drop !== 'comment') { t.comments.push(c); t.version += 1; }
        return send(201, c);
      }
      if (req.method === 'PATCH' && !m[2]) {
        if (body.ifStatus !== undefined && raceStatus) { raceStatus = false; return send(409, { error: 'moved', message: `ticket ${t.id} has moved.` }); }
        if (body.ifStatus !== undefined && body.ifStatus !== t.status) return send(409, { error: 'moved', message: `ticket ${t.id} has moved.` });
        if (body.status !== undefined && drop !== 'status') t.status = body.status;
        if (body.assignee !== undefined && drop !== 'assignee') t.assignee = body.assignee;
        t.version += 1;
        return send(200, { ticket: t, changed: Object.keys(body) });
      }
      return send(405, { error: 'method' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, ticket: t, close: () => new Promise((r) => server.close(r)) };
}

const writes = (fake) => fake.requests.filter((q) => q.method !== 'GET');

/** A claim marker in a folder of its own, never the checkout's real one. */
const tempMarker = () => join(mkdtempSync(join(tmpdir(), 'wc-move-marker-')), 'loop-pass-claim.json');

async function run(argv, fake, { stdin, markerFile = tempMarker() } = {}) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_LOOP_BUILD', TRACKER_TOKEN_LOOP_BUILD: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l), stdin, markerFile,
    config: {
      apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter',
      operatorId: DANE, operatorName: 'Dane', loopTags: [], mergeWords: ['merge'],
    },
  });
  const all = [...out, ...err].join('\n');
  assert.ok(!all.includes(TOKEN), 'the token is never printed');
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const WC7 = { id: 'WC-7', project: 'wavecenter', name: 'A ticket to move', status: 'building', assignee: MACHINE };

/** Sixty plain words of context. */
const CONTEXT = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');

function cardText({ asked = 'build the to-do list', context = CONTEXT, needed = 'Merge PR #12 when you are happy with it.\nYour move: Merge — review passed and the build is green', evidence = null, extra = '' } = {}) {
  const parts = [];
  if (asked !== null) parts.push('@@ASKED', asked);
  parts.push('@@WHEN', '2026-11-29, in chat');
  if (context !== null) parts.push('@@CONTEXT', context);
  if (needed !== null) parts.push('@@NEEDED', needed);
  if (evidence !== null) parts.push('@@EVIDENCE', evidence);
  return `${parts.join('\n')}${extra}\n`;
}

// ── status ──────────────────────────────────────────────────────────────────

test('status refuses both of Dane\'s statuses, names ask, and asks nothing of the tracker', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    for (const s of ['Needs your input', 'Ready to launch', 'ready to launch']) {
      const r = await run(['status', '--task', 'WC-7', '--status', s], fake);
      assert.equal(r.code, 2, r.err);
      assert.match(r.err, /is a handoff to Dane, not just a status\. Use `ask`/);
      assert.match(r.err, /npm run wavecenter -- ask --task WC-7 --status "(Needs your input|Ready to launch)" --body-file -/);
      assert.match(r.err, /Nothing was written\./);
    }
    // --no-card, the old door's escape hatch, does not open it here.
    const r = await run(['status', '--task', 'WC-7', '--status', 'Needs your input', '--no-card'], fake);
    assert.equal(r.code, 2);
    assert.equal(fake.requests.length, 0);
    assert.equal(fake.ticket.status, 'building');
  } finally { await fake.close(); }
});

test('status moves to a machine status, clears the assignee, reads back, and prints today\'s line', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    const r = await run(['status', '--task', 'wc-7', '--status', 'In review'], fake);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Task WC-7: "building" -> "in review", assigned: (nobody) (verified from the write response).');
    assert.deepEqual(writes(fake).map((q) => q.body), [{ status: 'in review', assignee: null }]);
    assert.equal(fake.ticket.status, 'in review');
    assert.equal(fake.ticket.assignee, null);
  } finally { await fake.close(); }
});

test('status --if-status guards the move: a ticket that moved exits 3 and writes nothing', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    const r = await run(['status', '--task', 'WC-7', '--status', 'Rework', '--if-status', 'In review'], fake);
    assert.equal(r.code, 3);
    assert.match(r.err, /NOT moved: expected status "In review" but the task is "building" — another loop or Dane got there first\. Take the next task\./);
    assert.equal(writes(fake).length, 0);
    const ok = await run(['status', '--task', 'WC-7', '--status', 'Rework', '--if-status', 'Building'], fake);
    assert.equal(ok.code, 0, ok.err);
    assert.deepEqual(writes(fake)[0].body, { status: 'rework', assignee: null, ifStatus: 'building' });
  } finally { await fake.close(); }
});

test('status: a move the tracker refuses as raced exits 3', async () => {
  const fake = await fakeTracker({ ticket: WC7, raceStatus: true });
  try {
    const r = await run(['status', '--task', 'WC-7', '--status', 'Queued', '--if-status', 'Building'], fake);
    assert.equal(r.code, 3);
    assert.match(r.err, /NOT moved: expected status "Building" but the tracker refused the write — ticket WC-7 has moved\. Another loop or Dane got there first\. Take the next task\./);
    assert.equal(fake.ticket.status, 'building');
  } finally { await fake.close(); }
});

test('status: a status or assignee that does not stick exits 1 and says which', async () => {
  let fake = await fakeTracker({ ticket: WC7, drop: 'status' });
  try {
    const r = await run(['status', '--task', 'WC-7', '--status', 'In review'], fake);
    assert.equal(r.code, 1);
    assert.equal(r.err, 'Status did NOT stick: asked for "In review", WC-7 reads back "building".');
    assert.equal(r.out, '');
  } finally { await fake.close(); }
  fake = await fakeTracker({ ticket: WC7, drop: 'assignee' });
  try {
    const r = await run(['status', '--task', 'WC-7', '--status', 'In review'], fake);
    assert.equal(r.code, 1);
    assert.equal(r.err, 'Assignees did NOT clear: loop-build (25) still on WC-7.');
  } finally { await fake.close(); }
  fake = await fakeTracker({ ticket: WC7, refuse: true });
  try {
    const r = await run(['status', '--task', 'WC-7', '--status', 'In review'], fake);
    assert.equal(r.code, 1);
    assert.match(r.err, /NOT moved: WC-7 to "In review": the tracker answered HTTP 500: the store is down/);
  } finally { await fake.close(); }
});

test('status usage mistakes exit 2 and ask nothing of the tracker', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    for (const argv of [
      ['status', '--status', 'Queued'],
      ['status', '--task', 'WC-7'],
      ['status', '--task', 'WC-7', '--status'],
      ['status', '--task', 'WC-7', '--status', 'Done'],
      ['status', '--task', 'SP-7', '--status', 'Queued'],
      ['status', '--task', 'WC-7', '--status', 'Queued', '--if-status', 'Sideways'],
    ]) {
      const r = await run(argv, fake);
      assert.equal(r.code, 2, `${argv.join(' ')}: ${r.err}`);
    }
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

// ── the card rules ──────────────────────────────────────────────────────────

test('card: a good card has no problems, and its move line is read', () => {
  const { problems, card } = checkCard(cardText());
  assert.deepEqual(problems, []);
  assert.deepEqual(readMove(card.needed), { move: 'Merge', reason: 'review passed and the build is green' });
  assert.equal(countWords('a — b ` c'), 3);
});

test('card refusal: no @@ASKED', () => {
  const { problems } = checkCard(cardText({ asked: null }));
  assert.ok(problems.some((p) => p.startsWith('@@ASKED is empty')), problems.join('\n'));
});

test('card refusal: a 30-word @@CONTEXT, and a 120-word one', () => {
  let { problems } = checkCard(cardText({ context: CONTEXT.split(' ').slice(0, 30).join(' ') }));
  assert.ok(problems.includes('@@CONTEXT is 30 words; the floor is 50. Under that it does not carry enough to act on.'), problems.join('\n'));
  ({ problems } = checkCard(cardText({ context: `${CONTEXT} ${CONTEXT}` })));
  assert.ok(problems.some((p) => p.startsWith('@@CONTEXT is 120 words; the ceiling is 100')), problems.join('\n'));
});

const REPLY_NEEDED = (last, head = 'Settle it.') => `${head}\n${last}`;
const reply = (last, opts, head) => checkCard(cardText({ needed: REPLY_NEEDED(last, head) }), opts).problems;

test('card Reply: every allowed form passes (WC-376)', () => {
  assert.deepEqual(reply('Your move: Reply "set to 97" or "keep 95".'), []);
  assert.deepEqual(reply('Your move: Reply A or B.', undefined, 'A) the old sort\nB) the new sort'), []);
  assert.deepEqual(reply('Your move: Reply — "go", or what to change.'), []);
  assert.deepEqual(reply('Your move: Reply in VS Code — it needs a conversation about the wording.'), []);
  assert.deepEqual(reply('Your move: Reply "fix it" to send the next agent session.'), []);
});

test('card Reply refusal: the WC-372 line, word for word, gives him no answer to click', () => {
  const p = reply('Your move: Reply, once the setting reads 97 or you want 95 kept.');
  assert.equal(p.length, 1);
  assert.match(p[0], /no answer to click/);
  assert.match(p[0], /quote the answers/);
  assert.match(p[0], /lettered list/);
  assert.match(p[0], /Reply in VS Code/);
});

test('card Reply refusal: a quote that is not an answer, a second question, mixed kinds, merge/close words, "reply here"', () => {
  assert.match(reply('Your move: Reply once the screen reads "Connected".')[0], /not an answer|no answer to click/);
  assert.match(reply('Your move: Reply "yes" or "no", then check "Connected" again.')[0], /not an answer/);
  assert.match(reply('Your move: Reply "A" or "B", and whether to also rename it.')[0], /second question/);
  assert.match(reply('Your move: Reply "A" or B.', undefined, 'A) one\nB) two')[0], /mixes quoted words and letters/);
  assert.match(reply('Your move: Reply A or "no".', undefined, 'A) one\nB) two')[0], /mixes letters and quoted words/);
  assert.match(reply('Your move: Reply A or C.', undefined, 'A) one\nB) two')[0], /no lettered option/);
  assert.match(reply('Your move: Reply "merge" or "wait".')[0], /merge or close word/);
  assert.match(reply('Your move: Reply "close it".')[0], /merge or close word/);
  assert.match(reply('Your move: Reply "yes" or "no".', undefined, 'Reply here with your pick.')[0], /no reply box/);
});

test('card Reply refusal: separators the page draws one button for, and merge/close words from the project lists (WC-376 rework)', () => {
  for (const line of ['Your move: Reply "yes" / "no".', 'Your move: Reply "yes", "no".', 'Your move: Reply "yes" and "no".']) {
    assert.ok(reply(line).length > 0, line);
  }
  assert.deepEqual(reply('Your move: Reply "a", "b" or "c".'), []);
  for (const w of ['ship it', 'approve', 'close the ticket', 'yes, close it']) {
    assert.match(reply(`Your move: Reply "${w}" or "wait".`)[0], /merge or close word/, w);
  }
  assert.match(reply('Your move: **Reply** "yes" or "no".')[0], /bold marks/);
  assert.deepEqual(reply('**Your move: Reply "yes" or "no".**'), []);
});

test('card Reply refusal: bold marks on answers, and a second question after the answers (WC-376 rework 2)', () => {
  for (const line of ['Your move: Reply — **"yes"** or **"no"**.', 'Your move: Reply: **"yes"** or "no".', 'Your move: Reply "yes" or **"no"**.', 'Your move: Reply "**yes**" or "no".']) {
    assert.match(reply(line).join(' '), /bold marks/, line);
  }
  assert.deepEqual(reply('Your move: Reply "yes" or "no" — a reply *today* keeps the lane running.'), []);
  assert.deepEqual(reply('**Your move:** Reply "yes" or "no".'), []);
  assert.match(reply('Your move: Reply A or B, and whether to rename it.', undefined, 'A) one\nB) two').join(' '), /second question/);
  assert.match(reply('Your move: Reply "yes" or "no" — and say which day.').join(' '), /second question/);
});

test('card Reply refusal: into Ready to launch, except the conflict card with lettered options', () => {
  const into = { status: 'ready to launch' };
  assert.match(reply('Your move: Reply "yes" or "no".', into)[0], /cannot go into Ready to launch/);
  assert.equal(reply('Your move: Reply A or B.', into, 'A) one\nB) two').length, 1);
  const conflict = `A) keep the old sort\nB) keep the new sort\n${SETTLE_REPLY_LINE}`;
  assert.deepEqual(reply('Your move: Reply A or B.', into, conflict), []);
  assert.deepEqual(reply('Your move: Reply "yes" or "no".', { status: 'needs your input' }), []);
});

test('card refusal: no "Your move:" line, a move line not last, a move with no reason, and "move it yourself"', () => {
  for (const needed of ['Please merge PR #12.', 'Your move: Merge — fine\nThanks!', 'Merge it.\nYour move: Merge', 'Move the ticket to Live yourself.\nYour move: Close — done']) {
    const { problems } = checkCard(cardText({ needed }));
    assert.ok(problems.length === 1, `${needed}: ${problems.join('\n')}`);
  }
  assert.match(checkCard(cardText({ needed: 'Please merge PR #12.' })).problems[0], /must END with one line naming his move/);
  assert.match(checkCard(cardText({ needed: 'Merge it.\nYour move: Merge' })).problems[0], /needs a short reason/);
  assert.match(checkCard(cardText({ needed: 'Move the ticket to Live yourself.\nYour move: Close — done' })).problems[0], /move the ticket himself/);
});

test('card refusal: a costly ask with no @@EVIDENCE, and evidence without its fence or time', () => {
  const needed = 'Drop the old table.\nYour move: Reply "yes, drop it" or "no, keep it"';
  let { problems } = checkCard(cardText({ needed }));
  assert.ok(problems.some((p) => p.startsWith('@@EVIDENCE is missing, and this ask is a costly one (drop)')), problems.join('\n'));
  ({ problems } = checkCard(cardText({ needed, evidence: 'I checked it.' })));
  assert.ok(problems.some((p) => p.startsWith('@@EVIDENCE has no fenced block')));
  assert.ok(problems.some((p) => p.startsWith('@@EVIDENCE needs exactly one "@@MEASURED 8:04pm" line')));
  ({ problems } = checkCard(cardText({ needed, evidence: '```\nselect count(*) from old;\n 0\n```\n@@MEASURED 12:40pm' })));
  assert.deepEqual(problems, []);
});

test('card refusal: a marker with text on its line, an unknown or repeated marker, and text before the first', () => {
  const cases = [
    [`@@ASKED build it\n@@CONTEXT\n${CONTEXT}\n@@NEEDED\nYour move: Reply "a" or "b"`, /@@ASKED must be alone on its line/],
    [`${cardText()}@@NOTES\nmore`, /"@@NOTES" is not a part of the card/],
    [`${cardText()}@@ASKED\nagain`, /@@ASKED is given twice/],
    [`Hello Dane\n${cardText()}`, /text before the first @@ part/],
  ];
  for (const [text, want] of cases) {
    const { problems } = checkCard(text);
    assert.ok(problems.some((p) => want.test(p)), `${want}: ${problems.join('\n')}`);
  }
});

test('card refusal: a "> " quote line, and a GitHub link by branch', () => {
  let { problems } = checkCard(cardText({ context: `> quoted\n${CONTEXT}` }));
  assert.ok(problems.some((p) => p.startsWith('@@CONTEXT has a "> " quote line (line 1)')), problems.join('\n'));
  ({ problems } = checkCard(cardText({ context: `${CONTEXT} https://github.com/o/r/blob/my-branch/a.md` })));
  assert.ok(problems.some((p) => p.startsWith('The card links GitHub files by branch')), problems.join('\n'));
  ({ problems } = checkCard(cardText({ asked: '> his own quote, kept as he wrote it' })));
  assert.deepEqual(problems, [], 'his words are fenced on the card, so a quote line of his is fine');
});

test('card: rendered with his words fenced first and the move line last; the read-back check finds both', () => {
  const { card } = checkCard(cardText({ asked: 'has ``` in it' }));
  const text = renderCard(card);
  assert.ok(text.indexOf('has ``` in it') < text.indexOf("WHAT'S GOING ON"));
  assert.match(text, /^````$/m, 'a fence longer than any backtick run in his words');
  assert.match(text, /^NEEDED FROM DANE: Merge PR #12/m);
  assert.equal(text.trim().split('\n').at(-2), 'Your move: Merge — review passed and the build is green');
  assert.equal(cardLanded(card, text), null);
  assert.match(cardLanded(card, text.replace('has ``` in it', '')), /Dane's own words/);
});

// ── ask ─────────────────────────────────────────────────────────────────────

test('ask: a card missing @@ASKED, with a 30-word @@CONTEXT, or without "Your move:" each exits 2 and writes nothing', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    for (const text of [
      cardText({ asked: null }),
      cardText({ context: CONTEXT.split(' ').slice(0, 30).join(' ') }),
      cardText({ needed: 'Please look at it.' }),
    ]) {
      const r = await run(['ask', '--task', 'WC-7', '--body-file', '-'], fake, { stdin: text });
      assert.equal(r.code, 2, r.err);
      assert.match(r.err, /^The card is not in the required shape:/);
      assert.match(r.err, /Nothing was posted and no status was moved\.$/);
    }
    assert.equal(fake.requests.length, 0, 'the card is checked before the tracker is asked anything');
  } finally { await fake.close(); }
});

test('ask posts the card, moves the ticket to Needs your input, assigns Dane, and reads both back', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    const r = await run(['ask', '--task', 'WC-7', '--body-file', '-'], fake, { stdin: cardText({ needed: 'Which name?\nYour move: Reply "keep the name" or "rename it"' }) });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Task WC-7: card 500 posted, "building" -> "needs your input", assigned: Dane (1).');
    assert.equal(fake.ticket.status, 'needs your input');
    assert.equal(fake.ticket.assignee, DANE);
    const posted = fake.ticket.comments[0].body;
    assert.match(posted, /build the to-do list/);
    assert.ok(posted.endsWith(MACHINE_LINE), 'a card is a loop\'s note, never taken for Dane\'s word');
    assert.deepEqual(writes(fake).at(-1).body, { status: 'needs your input', assignee: DANE, ifStatus: 'building' });
  } finally { await fake.close(); }
});

test('ask --no-move posts the card and leaves the status and assignee alone', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    const r = await run(['ask', '--task', 'WC-7', '--body-file', '-', '--no-move'], fake, { stdin: cardText() });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Task WC-7: card 500 posted (status untouched, --no-move).');
    assert.equal(fake.ticket.status, 'building');
    assert.equal(writes(fake).length, 1);
  } finally { await fake.close(); }
});

test('ask --status must be one of Dane\'s; a machine status exits 2', async () => {
  const fake = await fakeTracker({ ticket: WC7 });
  try {
    const r = await run(['ask', '--task', 'WC-7', '--status', 'In review', '--body-file', '-'], fake, { stdin: cardText() });
    assert.equal(r.code, 2);
    assert.match(r.err, /`ask` hands work to Dane, so --status must be one of: Needs your input, Ready to launch/);
    assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); }
});

test('ask to Ready to launch needs a PASS verdict as the newest review verdict', async () => {
  const sentBack = { id: 1, parent: null, author: MACHINE, body: 'REVIEW: sent back to Rework — tests fail', createdAt: '2026-11-29T10:00:00Z' };
  const passed = { id: 2, parent: null, author: MACHINE, body: 'REVIEW: PASSED — all good', createdAt: '2026-11-29T11:00:00Z' };
  let fake = await fakeTracker({ ticket: { ...WC7, status: 'in review', comments: [sentBack] } });
  try {
    const r = await run(['ask', '--task', 'WC-7', '--status', 'Ready to launch', '--body-file', '-'], fake, { stdin: cardText() });
    assert.equal(r.code, 2);
    assert.match(r.err, /"Ready to launch" is Dane's safe-to-merge signal, and the most recent review verdict on this ticket is not a PASS\./);
    assert.equal(writes(fake).length, 0);
  } finally { await fake.close(); }
  fake = await fakeTracker({ ticket: { ...WC7, status: 'in review', comments: [sentBack, passed] } });
  try {
    const r = await run(['ask', '--task', 'WC-7', '--status', 'Ready to launch', '--body-file', '-'], fake, { stdin: cardText() });
    assert.equal(r.code, 0, r.err);
    assert.equal(fake.ticket.status, 'ready to launch');
    assert.equal(fake.ticket.assignee, DANE);
  } finally { await fake.close(); }
});

test('ask refuses when Dane\'s own comment is the newest, and when he was already asked and has not answered', async () => {
  const his = { id: 3, parent: null, author: DANE, body: 'Use the second name.', createdAt: '2026-11-29T12:00:00Z' };
  let fake = await fakeTracker({ ticket: { ...WC7, comments: [his] } });
  try {
    const r = await run(['ask', '--task', 'WC-7', '--body-file', '-'], fake, { stdin: cardText() });
    assert.equal(r.code, 2);
    assert.match(r.err, /REFUSED — Dane's own comment is the NEWEST one on WC-7/);
    assert.equal(writes(fake).length, 0);
    const again = await run(['ask', '--task', 'WC-7', '--body-file', '-', '--after-his-answer'], fake, { stdin: cardText() });
    assert.equal(again.code, 0, again.err);
    // Now it sits in his status with a card he has not answered: asking again is refused.
    const twice = await run(['ask', '--task', 'WC-7', '--body-file', '-'], fake, { stdin: cardText() });
    assert.equal(twice.code, 2);
    assert.match(twice.err, /already in "needs your input" with a card Dane has not answered yet/);
  } finally { await fake.close(); }
});

test('ask: a card that does not land never moves the ticket; a status that does not stick exits 1', async () => {
  let fake = await fakeTracker({ ticket: WC7, drop: 'comment' });
  try {
    const r = await run(['ask', '--task', 'WC-7', '--body-file', '-'], fake, { stdin: cardText() });
    assert.equal(r.code, 1);
    assert.match(r.err, /The card did NOT land intact: card 500 is not on WC-7 when it is read back.*the status has NOT been moved/);
    assert.equal(fake.ticket.status, 'building');
    assert.equal(writes(fake).length, 1, 'no status write after a lost card');
  } finally { await fake.close(); }
  fake = await fakeTracker({ ticket: WC7, drop: 'assignee' });
  try {
    const r = await run(['ask', '--task', 'WC-7', '--body-file', '-'], fake, { stdin: cardText() });
    assert.equal(r.code, 1);
    assert.equal(r.err, 'Card posted and status moved to "needs your input", but Dane is NOT assigned — the handoff is incomplete.');
  } finally { await fake.close(); }
  fake = await fakeTracker({ ticket: WC7, drop: 'status' });
  try {
    const r = await run(['ask', '--task', 'WC-7', '--body-file', '-'], fake, { stdin: cardText() });
    assert.equal(r.code, 1);
    assert.match(r.err, /Card posted \(comment 500\), but the status did NOT stick: asked "Needs your input", got "building"\./);
  } finally { await fake.close(); }
});

// ── the build pass's claim marker (WC-285) ──────────────────────────────────

const markerNaming = (task) => {
  const file = tempMarker();
  writeFileSync(file, `${JSON.stringify({ task, skill: 'loop-build', at: '2026-11-29T20:00:00.000Z', pid: 1 }, null, 2)}\n`);
  return file;
};

test('status and ask clear the claim marker naming the ticket they hand on, and only that one', async () => {
  let fake = await fakeTracker({ ticket: WC7 });
  try {
    const markerFile = markerNaming('WC-7');
    const r = await run(['status', '--task', 'WC-7', '--status', 'In review'], fake, { markerFile });
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /\(pass marker cleared: WC-7 was handed on\)/);
    assert.equal(existsSync(markerFile), false);
  } finally { await fake.close(); }

  fake = await fakeTracker({ ticket: WC7 });
  try {
    const markerFile = markerNaming('WC-8');
    const r = await run(['status', '--task', 'WC-7', '--status', 'In review'], fake, { markerFile });
    assert.equal(r.code, 0, r.err);
    assert.equal(JSON.parse(readFileSync(markerFile, 'utf8')).task, 'WC-8', 'another ticket\'s marker is left alone');
  } finally { await fake.close(); }

  fake = await fakeTracker({ ticket: { ...WC7, status: 'queued' } });
  try {
    const markerFile = markerNaming('WC-7');
    const r = await run(['status', '--task', 'WC-7', '--status', 'Building'], fake, { markerFile });
    assert.equal(r.code, 0, r.err);
    assert.equal(existsSync(markerFile), true, 'a move INTO Building keeps the marker');
  } finally { await fake.close(); }

  fake = await fakeTracker({ ticket: WC7 });
  try {
    const markerFile = markerNaming('wc-7');
    const r = await run(['ask', '--task', 'WC-7', '--body-file', '-'], fake, { stdin: cardText(), markerFile });
    assert.equal(r.code, 0, r.err);
    assert.equal(existsSync(markerFile), false, 'ask clears it too (any letter case)');
  } finally { await fake.close(); }

  fake = await fakeTracker({ ticket: WC7, drop: 'status' });
  try {
    const markerFile = markerNaming('WC-7');
    const r = await run(['status', '--task', 'WC-7', '--status', 'In review'], fake, { markerFile });
    assert.equal(r.code, 1);
    assert.equal(existsSync(markerFile), true, 'a move that did not stick keeps the marker');
  } finally { await fake.close(); }
});
