import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY_NAME, keyFromEnv, parseTo, sendTestEmail } from './emailTest.mjs';

const KEY = 'test-key-not-real';
const base = { key: KEY, to: 'a@example.com', from: 'WaveCenter <noreply@wavecenter.com>' };
const reply = (status, body) => async () => ({ ok: status < 300, status, json: async () => body });

test('parseTo: takes the address after --to, and says plainly when it is missing or wrong', () => {
  assert.deepEqual(parseTo(['--to', 'a@example.com']), { to: 'a@example.com' });
  assert.match(parseTo([]).error, /--to/);
  assert.match(parseTo(['--to']).error, /--to/);
  assert.match(parseTo(['--to', 'nope']).error, /does not look like an email address/);
});

test('no key: a plain sentence naming BREVO_API_KEY, and nothing is sent', async () => {
  let called = false;
  const r = await sendTestEmail({ ...base, key: '', fetchImpl: async () => { called = true; } });
  assert.equal(r.ok, false);
  assert.match(r.reason, /BREVO_API_KEY is missing/);
  assert.equal(called, false);
});

test('accepted: returns Brevo\'s message id, and the request is Brevo\'s, from WaveCenter, with no reply-to, as a member\'s message is', async () => {
  let sentUrl, init, sent;
  const r = await sendTestEmail({ ...base, fetchImpl: async (url, i) => { sentUrl = url; init = i; sent = JSON.parse(i.body); return reply(201, { messageId: '<abc123@smtp-relay.mailin.fr>' })(); } });
  assert.deepEqual(r, { ok: true, id: '<abc123@smtp-relay.mailin.fr>' });
  assert.equal(sentUrl, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(init.headers['api-key'], KEY);
  assert.deepEqual(sent.sender, { name: 'WaveCenter', email: 'noreply@wavecenter.com' });
  assert.deepEqual(sent.to, [{ email: 'a@example.com' }]);
  assert.equal(typeof sent.textContent, 'string');
  assert.equal('replyTo' in sent, false);
});

test('refused: a failure with Brevo\'s reason, never a success (rule 6), and never the key', async () => {
  const r = await sendTestEmail({ ...base, fetchImpl: reply(400, { code: 'invalid_parameter', message: `Sender noreply@wavecenter.com is not valid ${KEY}` }) });
  assert.equal(r.ok, false);
  assert.match(r.reason, /HTTP 400.*not valid/);
  assert.ok(!r.reason.includes(KEY));
});

test('unreachable, or an answer with no message id, is a failure', async () => {
  const down = await sendTestEmail({ ...base, fetchImpl: async () => { throw new Error('offline'); } });
  assert.match(down.reason, /could not be reached/);
  const noId = await sendTestEmail({ ...base, fetchImpl: reply(201, {}) });
  assert.equal(noId.ok, false);
});

test('the script reads Brevo\'s key, never Resend\'s old one (WC-315 review)', () => {
  assert.equal(KEY_NAME, 'BREVO_API_KEY');
  assert.equal(keyFromEnv({ BREVO_API_KEY: 'b' }), 'b');
  assert.equal(keyFromEnv({ RESEND_API_KEY: 'r' }), undefined);
});
