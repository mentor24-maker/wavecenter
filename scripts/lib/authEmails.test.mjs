// WC-271: the account emails reach the live Supabase project on merge.
// Every test talks to a fake Management API; none reaches Supabase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  tomlStrings, emailSettings, buildAuthBody, compareFields, fieldLines, scrubToken, checkLive, pushLive,
  touchesEmails, emailPreMergeStep, EMAIL_KINDS, LIVE_PROJECT_REF, TOKEN_SECRET,
} from './authEmails.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readRepo = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const TOKEN = 'sbp_0123456789abcdefTESTTOKEN';
const SHA = 'b'.repeat(40);
const ENV = { LOOP_HEAD_SHA: SHA, LOOP_BASE_BRANCH: 'main', LOOP_PR_NUMBER: '240', [TOKEN_SECRET]: TOKEN };

/** A fake Management API holding `state`; records each call. */
function fakeApi({ state = {}, patchStatus = 200, getStatus = 200, keep = (body) => body, errorBody } = {}) {
  const calls = [];
  const live = { ...state };
  const fetch = async (url, opts) => {
    calls.push({ url, method: opts.method, auth: opts.headers.Authorization, body: opts.body ? JSON.parse(opts.body) : null });
    const reply = (status, json) => ({ ok: status < 300, status, text: async () => (typeof json === 'string' ? json : JSON.stringify(json)) });
    if (opts.method === 'PATCH') {
      if (patchStatus >= 300) return reply(patchStatus, errorBody ?? { message: 'refused' });
      Object.assign(live, keep(JSON.parse(opts.body)));
      return reply(patchStatus, live);
    }
    if (getStatus >= 300) return reply(getStatus, errorBody ?? { message: 'nope' });
    return reply(getStatus, { ...live, smtp_host: 'smtp.resend.com', rate_limit_email_sent: 30 });
  };
  return { fetch, calls, live };
}

/** A fake git: the fetch, the diff, and `git show <sha>:<path>` from the repository's own files. */
function fakeGit({ diff = '', fetchStatus = 0, show = (p) => readRepo(p) } = {}) {
  const ran = [];
  const run = (cmd, args) => {
    ran.push(args.join(' '));
    if (args.includes('fetch')) return { status: fetchStatus, stdout: '', stderr: fetchStatus ? 'fatal: could not read' : '' };
    if (args.includes('diff')) return { status: 0, stdout: diff, stderr: '' };
    if (args.includes('show')) {
      const p = args[args.length - 1].split(':').slice(1).join(':');
      try { return { status: 0, stdout: show(p), stderr: '' }; } catch { return { status: 128, stdout: '', stderr: `fatal: path '${p}' does not exist` }; }
    }
    return { status: 0, stdout: '', stderr: '' };
  };
  return { run, ran };
}

const allOutput = (r) => (r.lines || []).join('\n');

test('config.toml reading: sections, quoted strings, comments skipped', () => {
  const t = tomlStrings('# [x]\n[a.b]\nsubject = "Hi \\"you\\""\nn = 3\n# k = "no"\n[c]\nk = "v" # note\n');
  assert.deepEqual(t, { 'a.b': { subject: 'Hi "you"' }, c: { k: 'v' } });
});

test('the real config.toml names three subjects, three designs and the sender', () => {
  const s = emailSettings(readRepo('supabase/config.toml'));
  assert.equal(s.ok, true, s.error);
  assert.deepEqual(s.subjects, {
    confirmation: 'Confirm your WaveCenter email',
    email_change: 'Confirm your new WaveCenter email address',
    recovery: 'Reset your WaveCenter password',
  });
  assert.equal(s.paths.recovery, 'supabase/templates/recovery.html');
  assert.equal(s.senderName, 'WaveCenter Admin');
});

test('a missing subject, design path or sender is a named error', () => {
  assert.match(emailSettings('[auth.email.template.confirmation]\ncontent_path = "./supabase/templates/c.html"').error, /no subject for \[auth\.email\.template\.confirmation\]/);
  const noSender = EMAIL_KINDS.map((k) => `[auth.email.template.${k}]\nsubject = "s"\ncontent_path = "./supabase/templates/${k}.html"`).join('\n');
  assert.match(emailSettings(noSender).error, /no sender_name under \[local_smtp\]/);
  assert.match(emailSettings(noSender.replace('./supabase/templates/recovery.html', '../etc/passwd')).error, /outside supabase\/templates/);
});

test('the body carries all three subjects, all three designs byte for byte, and the sender name', () => {
  const r = buildAuthBody({ read: readRepo });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(Object.keys(r.body).sort(), [
    'mailer_subjects_confirmation', 'mailer_subjects_email_change', 'mailer_subjects_recovery',
    'mailer_templates_confirmation_content', 'mailer_templates_email_change_content', 'mailer_templates_recovery_content',
    'smtp_sender_name',
  ]);
  for (const kind of EMAIL_KINDS) {
    assert.equal(r.body[`mailer_templates_${kind}_content`], readRepo(`supabase/templates/${kind}.html`));
  }
  assert.equal(r.body.mailer_subjects_recovery, 'Reset your WaveCenter password');
  assert.equal(r.body.smtp_sender_name, 'WaveCenter Admin');
  assert.match(buildAuthBody({ read: (p) => (p.endsWith('.html') ? '  ' : readRepo(p)) }).error, /is empty/);
});

test('push: sends to the live project, reads back, and every field matches', async () => {
  const { body } = buildAuthBody({ read: readRepo });
  const api = fakeApi();
  const r = await pushLive({ token: TOKEN, body, fetch: api.fetch });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(api.calls.map((c) => c.method), ['PATCH', 'GET']);
  assert.equal(api.calls[0].url, `https://api.supabase.com/v1/projects/${LIVE_PROJECT_REF}/config/auth`);
  assert.equal(api.calls[0].auth, `Bearer ${TOKEN}`);
  assert.deepEqual(api.calls[0].body, body, 'only the seven email fields are sent');
  assert.equal(r.rows.length, 7);
  assert.ok(r.rows.every((row) => row.matches));
});

test('push: a read-back that differs in any field fails and names it', async () => {
  const { body } = buildAuthBody({ read: readRepo });
  for (const field of Object.keys(body)) {
    const api = fakeApi({ keep: (b) => ({ ...b, [field]: `${b[field]}<!-- changed -->` }) });
    const r = await pushLive({ token: TOKEN, body, fetch: api.fetch });
    assert.equal(r.ok, false);
    assert.ok(r.error.includes(field), `${field} is named`);
    assert.equal(r.rows.filter((row) => !row.matches).length, 1);
  }
});

test('push: an HTTP error fails, names the status, and never says success', async () => {
  const { body } = buildAuthBody({ read: readRepo });
  const refused = await pushLive({ token: TOKEN, body, fetch: fakeApi({ patchStatus: 401, errorBody: { message: 'Unauthorized' } }).fetch });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /HTTP 401/);
  assert.match(refused.error, /SUPABASE_ACCESS_TOKEN in Doppler was refused/);
  const unread = await pushLive({ token: TOKEN, body, fetch: fakeApi({ getStatus: 500 }).fetch });
  assert.equal(unread.ok, false);
  assert.match(unread.error, /accepted the push, but it could not be read back: .*HTTP 500/);
  const down = await pushLive({ token: TOKEN, body, fetch: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(down.ok, false);
  assert.match(down.error, /could not reach Supabase: fetch failed/);
});

test('check: read-only, one row per field, and says when live differs', async () => {
  const { body } = buildAuthBody({ read: readRepo });
  const same = fakeApi({ state: body });
  const ok = await checkLive({ token: TOKEN, body, fetch: same.fetch });
  assert.equal(ok.allMatch, true);
  assert.deepEqual(same.calls.map((c) => c.method), ['GET']);
  const lines = fieldLines(ok.rows);
  assert.equal(lines.length, 7);
  assert.match(lines.join('\n'), /recovery subject \(mailer_subjects_recovery\): matches/);
  assert.match(lines.join('\n'), /sender name \(smtp_sender_name\): matches/);
  const old = await checkLive({ token: TOKEN, body, fetch: fakeApi({ state: { ...body, mailer_templates_confirmation_content: '<h2>Confirm your signup</h2>' } }).fetch });
  assert.equal(old.allMatch, false);
  assert.match(fieldLines(old.rows).join('\n'), /confirmation design \(mailer_templates_confirmation_content\): DIFFERS/);
  assert.match((await checkLive({ token: '', body, fetch: same.fetch })).error, /SUPABASE_ACCESS_TOKEN is not set/);
});

test('the token never appears in any output line, even when Supabase echoes it', async () => {
  const { body } = buildAuthBody({ read: readRepo });
  const echo = fakeApi({ patchStatus: 400, errorBody: { message: `bad token ${TOKEN}` } });
  const r = await pushLive({ token: TOKEN, body, fetch: echo.fetch });
  assert.equal(r.error.includes(TOKEN), false);
  assert.equal(scrubToken(`x ${TOKEN} y sbp_other123`, TOKEN), 'x <token> y <token>');
  const step = await emailPreMergeStep({ env: ENV, repoDir: '/repo', run: fakeGit({ diff: 'supabase/templates/recovery.html\n' }).run, fetch: echo.fetch });
  assert.equal(step.code, 1);
  assert.equal(allOutput(step).includes(TOKEN), false);
  const good = await emailPreMergeStep({ env: ENV, repoDir: '/repo', run: fakeGit({ diff: 'supabase/config.toml\n' }).run, fetch: fakeApi().fetch });
  assert.equal(allOutput(good).includes(TOKEN), false);
});

test('only design files and config.toml count as an email change', () => {
  assert.equal(touchesEmails(['supabase/templates/recovery.html']), true);
  assert.equal(touchesEmails(['supabase/config.toml']), true);
  assert.equal(touchesEmails(['supabase/migrations/1_x.sql', 'app/page.tsx', 'docs/supabase/config.toml']), false);
  assert.equal(touchesEmails([]), false);
});

test('pre-merge: a PR touching no email file never calls the API', async () => {
  const { run, ran } = fakeGit({ diff: '' });
  const api = fakeApi();
  const r = await emailPreMergeStep({ env: { ...ENV, [TOKEN_SECRET]: '' }, repoDir: '/repo', run, fetch: api.fetch });
  assert.equal(r.code, 0);
  assert.deepEqual(r.lines, ['Account emails: this PR has no email change.']);
  assert.equal(api.calls.length, 0);
  assert.ok(ran.some((l) => l.includes(`refs/remotes/origin/main...${SHA} -- supabase/templates supabase/config.toml`)), 'diffs only the email files, from where the branch left main');
});

test('pre-merge: a PR touching an email file with no token stops the merge, naming the Doppler secret', async () => {
  const api = fakeApi();
  const r = await emailPreMergeStep({ env: { ...ENV, [TOKEN_SECRET]: '' }, repoDir: '/repo', run: fakeGit({ diff: 'supabase/templates/recovery.html\n' }).run, fetch: api.fetch });
  assert.equal(r.code, 1);
  assert.match(allOutput(r), /SUPABASE_ACCESS_TOKEN is not set in Doppler/);
  assert.match(allOutput(r), /PR #240 was NOT merged/);
  assert.equal(api.calls.length, 0);
});

test('pre-merge: the emails are read from the commit about to merge and pushed', async () => {
  const shown = [];
  const git = fakeGit({ diff: 'supabase/templates/recovery.html\n', show: (p) => { shown.push(p); return p.endsWith('recovery.html') ? '<p>new design</p>' : readRepo(p); } });
  const api = fakeApi();
  const r = await emailPreMergeStep({ env: ENV, repoDir: '/repo', run: git.run, fetch: api.fetch });
  assert.equal(r.code, 0, allOutput(r));
  assert.match(allOutput(r), /read every one back/);
  assert.ok(git.ran.some((l) => l.includes(`show ${SHA}:supabase/templates/recovery.html`)));
  assert.equal(api.calls[0].body.mailer_templates_recovery_content, '<p>new design</p>');
  assert.ok(shown.includes('supabase/config.toml'));
});

test('pre-merge: a failed push or read-back exits non-zero and says nothing merged', async () => {
  for (const api of [fakeApi({ patchStatus: 503 }), fakeApi({ keep: (b) => ({ ...b, smtp_sender_name: 'Supabase Auth' }) })]) {
    const r = await emailPreMergeStep({ env: ENV, repoDir: '/repo', run: fakeGit({ diff: 'supabase/config.toml\n' }).run, fetch: api.fetch });
    assert.equal(r.code, 1);
    assert.match(allOutput(r), /PR #240 was NOT merged/);
  }
  const missing = await emailPreMergeStep({ env: ENV, repoDir: '/repo', run: fakeGit({ diff: 'supabase/templates/recovery.html\n', show: (p) => { if (p.endsWith('.html')) throw new Error('gone'); return readRepo(p); } }).run, fetch: fakeApi().fetch });
  assert.equal(missing.code, 1);
  assert.match(allOutput(missing), /could not be read from commit/);
});

test('pre-merge: an odd commit or branch, or a failed fetch, stops before the API', async () => {
  for (const env of [{ ...ENV, LOOP_HEAD_SHA: '' }, { ...ENV, LOOP_BASE_BRANCH: '-x' }]) {
    const git = fakeGit();
    const r = await emailPreMergeStep({ env, repoDir: '/repo', run: git.run, fetch: () => assert.fail('no API call') });
    assert.equal(r.code, 1);
    assert.deepEqual(git.ran, []);
  }
  const r = await emailPreMergeStep({ env: ENV, repoDir: '/repo', run: fakeGit({ fetchStatus: 128 }).run, fetch: () => assert.fail('no API call') });
  assert.equal(r.code, 1);
  assert.match(allOutput(r), /could not fetch main/);
});

test('pre_merge.mjs runs the database step first, then the email step', () => {
  const src = readFileSync(new URL('../pre_merge.mjs', import.meta.url), 'utf8');
  const db = src.indexOf('preMergeStep({');
  const mail = src.indexOf('emailPreMergeStep({');
  assert.ok(db > 0 && mail > db, 'database step comes first');
  assert.match(src.slice(db, mail), /if \(db\.code !== 0\)/, 'a failed database step stops before the email step');
});
