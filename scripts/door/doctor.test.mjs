/**
 * WaveCenter's own health check (WC-295): the door's `repo-check` against a
 * fake tracker (a local HTTP server answering the project record the way the
 * real tracker does), and `npm run doctor`'s whole run with Doppler and the
 * repository check stood in for.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { runDoorCommand, DOOR_COMMANDS } from './commands.mjs';
import { projectEditUrl, repoName, repoVerdict, runDoctor } from './doctor.mjs';
import { EXPECTED_SECRETS, TRACKER_SEATS, expectedFor, laneSecret } from '../lib/expectedSecrets.mjs';

const TOKEN = 'fake-token-never-printed-295';

async function fakeTracker({ project = { slug: 'wavecenter', name: 'WaveCenter', repo: 'mentor24-maker/wavecenter' }, status = 200 } = {}) {
  const requests = [];
  const server = createServer(async (req, res) => {
    for await (const chunk of req) void chunk;
    requests.push({ method: req.method, url: req.url });
    const send = (code, json) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized' });
    if (req.method === 'GET' && req.url === '/projects/wavecenter') {
      if (status !== 200) return send(status, { error: 'boom', message: 'the database is down.' });
      return send(200, project);
    }
    return send(404, { error: 'not-found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((r) => server.close(r)) };
}

async function run(argv, fake, { config = {} } = {}) {
  const out = [];
  const err = [];
  const code = await runDoorCommand(argv, {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_RELAY', TRACKER_TOKEN_RELAY: TOKEN },
    out: (l) => out.push(l), err: (l) => err.push(l),
    config: { apiUrl: fake?.baseUrl ?? 'http://127.0.0.1:9', pageUrl: 'http://mac-mini.local:4180', prefix: 'WC', project: 'wavecenter', operatorName: 'Dane', githubRepo: 'mentor24-maker/wavecenter', ...config },
  });
  assert.ok(![...out, ...err].join('\n').includes(TOKEN), 'the token is never printed');
  return { code, out, err };
}

// ── repo-check ───────────────────────────────────────────────────────────────

test('repo-check is a door command', () => {
  assert.ok(DOOR_COMMANDS.includes('repo-check'));
});

test('repo-check: the same repository, written another way, agrees; exit 0, one GET and nothing written', async () => {
  const fake = await fakeTracker({ project: { slug: 'wavecenter', repo: 'https://github.com/Mentor24-Maker/WaveCenter.git' } });
  const r = await run(['repo-check'], fake);
  await fake.close();
  assert.equal(r.code, 0);
  assert.deepEqual(r.out, ['repository: the tracker project "wavecenter" and githubRepo agree: mentor24-maker/wavecenter.']);
  assert.deepEqual(r.err, ['  tracker: 1 request(s) this run']);
  assert.deepEqual(fake.requests, [{ method: 'GET', url: '/projects/wavecenter' }]);
});

test('repo-check: an empty record is reported with where to fill it in, and passes', async () => {
  const fake = await fakeTracker({ project: { slug: 'wavecenter', repo: null } });
  const r = await run(['repo-check'], fake);
  await fake.close();
  assert.equal(r.code, 0);
  assert.equal(r.out[0], 'repository: the tracker project "wavecenter" has no GitHub repository recorded; the loops use githubRepo mentor24-maker/wavecenter. Fill it in on http://mac-mini.local:4180/projects/wavecenter/edit.');
});

test('repo-check: a different repository fails, naming both', async () => {
  const fake = await fakeTracker({ project: { slug: 'wavecenter', repo: 'someone/else' } });
  const r = await run(['repo-check'], fake);
  await fake.close();
  assert.equal(r.code, 1);
  assert.match(r.out[0], /^repository: DIFFERENT\. The tracker project "wavecenter" records someone\/else, but githubRepo in spirality\.project\.json is mentor24-maker\/wavecenter/);
});

test('repo-check: a tracker that fails, or answers with no repo field, could not tell: exit 1, never a pass', async () => {
  let fake = await fakeTracker({ status: 500 });
  let r = await run(['repo-check'], fake);
  await fake.close();
  assert.equal(r.code, 1);
  assert.match(r.err[0], /^repo-check: could not read the tracker project "wavecenter": /);
  assert.deepEqual(r.out, []);

  fake = await fakeTracker({ project: { slug: 'wavecenter' } });
  r = await run(['repo-check'], fake);
  await fake.close();
  assert.equal(r.code, 1);
  assert.match(r.err[0], /has no repo field at all, so this check cannot tell/);
});

test('repo-check: no projectSlug, or no sign-in, exits 1 without asking the tracker', async () => {
  const fake = await fakeTracker();
  let r = await run(['repo-check'], fake, { config: { project: '' } });
  assert.equal(r.code, 1);
  assert.match(r.err[0], /names no projectSlug/);
  r = await runDoorCommand(['repo-check'], {
    env: { TRACKER_TOKEN_NAME: 'TRACKER_TOKEN_RELAY' },
    out: () => {}, err: () => {},
    config: { apiUrl: fake.baseUrl, pageUrl: 'http://x', project: 'wavecenter', githubRepo: 'o/r' },
  });
  await fake.close();
  assert.equal(r, 1);
  assert.equal(fake.requests.length, 0);
});

test('repoName and repoVerdict: every way of writing a GitHub repository is the same one', () => {
  for (const v of ['o/r', 'O/R', 'https://github.com/o/r', 'https://github.com/o/r/', 'https://github.com/o/r.git', 'git@github.com:o/r.git', 'ssh://git@github.com/o/r']) {
    assert.equal(repoName(v), 'o/r', v);
  }
  assert.equal(repoVerdict({ configRepo: 'o/r', trackerRepo: '  ', slug: 's', editUrl: 'e' }).ok, true);
  assert.equal(repoVerdict({ configRepo: 'o/r', trackerRepo: 'o/other', slug: 's', editUrl: 'e' }).ok, false);
  assert.equal(projectEditUrl('http://h:1/', 'a b'), 'http://h:1/projects/a%20b/edit');
});

// ── the whole doctor ─────────────────────────────────────────────────────────

const SETTINGS = { dopplerProject: 'wavecenter', dopplerConfig: 'dev', projectLanes: ['loop-handoff'] };
const namesFor = (config) => new Set(expectedFor(SETTINGS).filter((s) => s.configs.includes(config)).map((s) => s.name));

async function doctor({ namesIn, repoCheck = async () => ({ code: 0 }) }) {
  const out = [];
  const err = [];
  const code = await runDoctor({ settings: SETTINGS, namesIn, repoCheck, out: (l) => out.push(l), err: (l) => err.push(l) });
  return { code, out, err, text: [...out, ...err].join('\n') };
}

test('doctor: every key there and the repository agrees: exit 0', async () => {
  const asked = [];
  const r = await doctor({ namesIn: async (project, config) => { asked.push([project, config]); return { names: namesFor(config) }; } });
  assert.equal(r.code, 0);
  assert.deepEqual(asked, [['wavecenter', 'dev'], ['wavecenter', 'prd']]);
  assert.equal(r.out[0], 'Doppler project wavecenter, config dev, prd (names only, never values)');
  assert.match(r.text, /doctor: every expected key is in Doppler\./);
  assert.match(r.text, /TRACKER_TOKEN_LOOP_HANDOFF\s+present\s+not needed/);
});

test('doctor: one missing key fails, and names it', async () => {
  const r = await doctor({ namesIn: async (_, config) => { const n = namesFor(config); n.delete('SUPABASE_ANON_KEY'); return { names: n }; } });
  assert.equal(r.code, 1);
  assert.match(r.text, /SUPABASE_ANON_KEY\s+MISSING\s+MISSING/);
  assert.match(r.text, /doctor: something is MISSING or unreadable/);
});

test('doctor: a config Doppler would not read is a failure, never a pass', async () => {
  const r = await doctor({ namesIn: async (_, config) => (config === 'prd' ? { error: 'no access' } : { names: namesFor(config) }) });
  assert.equal(r.code, 1);
  assert.match(r.text, /Could not read config prd: no access/);
  assert.match(r.text, /SUPABASE_URL\s+present\s+unreadable/);
});

test('doctor: a failed or unrunnable repository check fails the doctor even with every key there', async () => {
  let r = await doctor({ namesIn: async (_, c) => ({ names: namesFor(c) }), repoCheck: async () => ({ code: 1 }) });
  assert.equal(r.code, 1);
  assert.match(r.text, /doctor: the repository check FAILED \(above\)\./);
  r = await doctor({ namesIn: async (_, c) => ({ names: namesFor(c) }), repoCheck: async () => ({ error: 'ENOENT' }) });
  assert.equal(r.code, 1);
  assert.match(r.text, /doctor: could not run the repository check \(ENOENT\)\./);
});

test('expectedFor: the website keys, then one tracker sign-in per seat and per project lane, in the lanes\' config', () => {
  const expected = expectedFor(SETTINGS);
  const names = expected.map((s) => s.name);
  assert.equal(new Set(names).size, names.length, 'no name twice');
  for (const s of EXPECTED_SECRETS) assert.ok(names.includes(s.name), s.name);
  for (const s of TRACKER_SEATS) assert.deepEqual(expected.find((e) => e.name === s.name).configs, ['dev'], s.name);
  assert.equal(laneSecret('loop-handoff'), 'TRACKER_TOKEN_LOOP_HANDOFF');
  assert.ok(names.includes('TRACKER_TOKEN_LOOP_HANDOFF'));
  assert.ok(!names.includes('TRACKER_TOKEN_OPERATOR'), "Dane's own page sign-in is never asked for");
});

test('the doctor imports nothing from the old loop copy', () => {
  for (const file of ['../doctor.mjs', './doctor.mjs', '../lib/expectedSecrets.mjs']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(!/from\s+['"][^'"]*loop\//.test(src), file);
  }
});
