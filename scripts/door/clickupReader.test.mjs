/**
 * WaveCenter's small ClickUp reader (WC-282), against a fake ClickUp: a
 * local HTTP server answering GET /api/v2/task/<id> and its comments,
 * newest first, 25 a page.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createClickupReader } from './clickupReader.mjs';

const TOKEN = 'pk_fake_never_printed';

async function fakeClickup({ comments = 0, failComments = false } = {}) {
  const requests = [];
  // Oldest first: comment 1 at 1000 ms, comment 2 at 2000 ms, ...
  const all = Array.from({ length: comments }, (_, i) => ({ id: String(i + 1), comment_text: `c${i + 1}`, date: String((i + 1) * 1000) }));
  const server = createServer((req, res) => {
    requests.push({ url: req.url, auth: req.headers.authorization, method: req.method });
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.headers.authorization !== TOKEN) return send(401, { err: 'Token invalid' });
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/v2/task/old1') {
      return send(200, { id: 'old1', tags: [{ name: 'from-wavecenter' }], markdown_description: 'His words', description: 'plain' });
    }
    if (u.pathname === '/api/v2/task/old1/comment') {
      if (failComments) return send(500, { err: 'down' });
      const start = u.searchParams.get('start');
      const older = start ? all.filter((c) => Number(c.date) < Number(start)) : all;
      return send(200, { comments: older.slice().reverse().slice(0, 25) });
    }
    return send(404, { err: 'Task not found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { apiBase: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((r) => server.close(r)) };
}

test('a ClickUp ticket is read whole: its tags, body and every comment, oldest first, across pages', async () => {
  const fake = await fakeClickup({ comments: 60 });
  try {
    const read = await createClickupReader({ token: TOKEN, apiBase: fake.apiBase }).readTicket('old1');
    assert.equal(read.ok, true, read.problem);
    assert.deepEqual(read.ticket.tags, ['from-wavecenter']);
    assert.equal(read.ticket.description, 'His words');
    assert.equal(read.ticket.comments.length, 60);
    assert.deepEqual(read.ticket.comments[0], { text: 'c1', date: '1000' });
    assert.deepEqual(read.ticket.comments.at(-1), { text: 'c60', date: '60000' });
    assert.equal(fake.requests.filter((q) => q.url.includes('/comment')).length, 3);
    assert.ok(fake.requests.every((q) => q.method === 'GET'), 'it only ever reads');
  } finally { await fake.close(); }
});

test('a ticket or comments that cannot be read say so, and a missing token is refused before any request', async () => {
  const fake = await fakeClickup({ failComments: true });
  try {
    const reader = createClickupReader({ token: TOKEN, apiBase: fake.apiBase });
    const missing = await reader.readTicket('nope');
    assert.equal(missing.ok, false);
    assert.match(missing.problem, /reading ClickUp ticket nope failed: ClickUp answered HTTP 404: Task not found/);
    const noComments = await reader.readTicket('old1');
    assert.equal(noComments.ok, false);
    assert.match(noComments.problem, /could not read the comments on ClickUp ticket old1/);
    assert.ok(!`${missing.problem}${noComments.problem}`.includes(TOKEN));
  } finally { await fake.close(); }
  assert.throws(() => createClickupReader({ token: '' }), /CLICKUP_API_TOKEN/);
});
