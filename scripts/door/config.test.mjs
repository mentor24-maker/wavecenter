// WaveCenter's own settings reader (WC-287): scripts/door/config.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkSettings, findSettingsFile, readSettings, SettingsError, SETTINGS_FILE, SETTINGS_KEYS } from './config.mjs';
import { readDoorConfig } from './tracker.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const REAL = JSON.parse(readFileSync(join(REPO, SETTINGS_FILE), 'utf8'));
const MINIMAL = {
  projectSlug: 'wavecenter', githubRepo: 'owner/repo', dopplerProject: 'wavecenter', dopplerConfig: 'dev',
  launchdPrefix: 'com.wavecenter', logDir: '~/loop-logs',
};

test("WaveCenter's own settings file reads clean, every key in it known", () => {
  const s = checkSettings(REAL);
  assert.equal(s.projectSlug, 'wavecenter');
  assert.equal(s.trackerPrefix, 'WC');
  assert.equal(s.trackerUrl, 'http://mac-mini.local:4180');
  assert.equal(s.trackerApiUrl, 'http://127.0.0.1:4180');
  assert.deepEqual([...s.preMergeCommand], REAL.preMergeCommand);
  assert.ok(Object.isFrozen(s));
});

test("WaveCenter's settings file says it runs its own lanes, and a blank value is refused", () => {
  assert.equal(checkSettings(REAL).ownLanes, 'WC-278');
  assert.equal(checkSettings(MINIMAL).ownLanes, null);
  assert.throws(() => checkSettings({ ...MINIMAL, ownLanes: ' ' }), /"ownLanes" must be/);
});

test('a left-out setting takes its fallback; trackerApiUrl falls back to trackerUrl', () => {
  const s = checkSettings({ ...MINIMAL, tracker: 'api', trackerUrl: 'http://mini.local:4180/' });
  assert.equal(s.trackerApiUrl, 'http://mini.local:4180');
  assert.equal(s.trackerPort, null);
  assert.equal(s.trackerHost, '127.0.0.1');
  assert.deepEqual([...s.mergePhrases], ['merge', 'merge it', 'ship it', 'approve']);
  assert.equal(s.operatorName, 'Dane');
});

test('a missing required setting, a typo and a bad value are each refused, naming the key', () => {
  for (const key of ['projectSlug', 'logDir', 'dopplerProject', 'dopplerConfig', 'launchdPrefix', 'githubRepo']) {
    const raw = { ...MINIMAL };
    delete raw[key];
    assert.throws(() => checkSettings(raw), (err) => err instanceof SettingsError && err.message.includes(`"${key}" is missing`), key);
  }
  assert.throws(() => checkSettings({ ...MINIMAL, projctSlug: 'x' }), /"projctSlug" is not a setting/);
  assert.throws(() => checkSettings({ ...MINIMAL, projectSlug: 'Wave Center' }), /"projectSlug" must be/);
  assert.throws(() => checkSettings({ ...MINIMAL, trackerPort: 70000 }), /"trackerPort" must be a port/);
  assert.throws(() => checkSettings({ ...MINIMAL, trackerPrefix: 'wc' }), /"trackerPrefix"/);
  assert.throws(() => checkSettings({ ...MINIMAL, tracker: 'api' }), /"trackerUrl"/);
  assert.throws(() => checkSettings([]), /one JSON object/);
});

test('a tracker address with a sign-in or a path in it is refused', () => {
  assert.throws(() => checkSettings({ ...MINIMAL, trackerUrl: 'http://me:pw@mini.local:4180' }), (err) => /no sign-in/.test(err.message) && !err.message.includes('pw'));
  assert.throws(() => checkSettings({ ...MINIMAL, trackerUrl: 'http://mini.local:4180/api' }), /"trackerUrl"/);
  assert.throws(() => checkSettings({ ...MINIMAL, trackerUrl: 'ftp://mini.local' }), /"trackerUrl"/);
});

test('TRACKER_URL and TRACKER_API_URL override the file, and are checked too', () => {
  const s = checkSettings({ ...REAL }, { env: { TRACKER_API_URL: 'http://localhost:9999' } });
  assert.equal(s.trackerApiUrl, 'http://localhost:9999');
  assert.equal(s.trackerUrl, 'http://mac-mini.local:4180');
  assert.throws(() => checkSettings({ ...REAL }, { env: { TRACKER_URL: 'not an address' } }), /TRACKER_URL \(which overrides/);
});

test('the reader finds the nearest settings file upward, and says plainly when there is none or it is broken', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wc-settings-'));
  try {
    const deep = join(dir, 'a', 'b');
    mkdirSync(deep, { recursive: true });
    writeFileSync(join(dir, SETTINGS_FILE), JSON.stringify(MINIMAL));
    assert.equal(findSettingsFile(deep), join(dir, SETTINGS_FILE));
    assert.equal(readSettings({ cwd: deep, env: {} }).launchdPrefix, 'com.wavecenter');
    writeFileSync(join(dir, SETTINGS_FILE), '{ not json');
    assert.throws(() => readSettings({ cwd: deep, env: {} }), /is not valid JSON/);
    assert.throws(() => readSettings({ file: 'nope.json', cwd: dir, env: {} }), /could not be read \(ENOENT\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the door's settings come from this reader, as before", () => {
  const door = readDoorConfig(undefined, {});
  assert.equal(door.apiUrl, 'http://127.0.0.1:4180');
  assert.equal(door.pageUrl, 'http://mac-mini.local:4180');
  assert.equal(door.prefix, 'WC');
  assert.equal(door.project, 'wavecenter');
  assert.equal(door.operatorId, 1);
  assert.equal(door.githubRepo, REAL.githubRepo);
  assert.equal(door.logDir, '~/loop-logs');
});

test('project_config.mjs prints one value per line for the shell runners, an empty line for an unset one', () => {
  const ask = (key) => spawnSync(process.execPath, [join(REPO, 'scripts/project_config.mjs'), key], { cwd: REPO, encoding: 'utf8', env: { ...process.env, TRACKER_URL: '', TRACKER_API_URL: '' } });
  assert.equal(ask('projectSlug').stdout, 'wavecenter\n');
  assert.equal(ask('launchdPrefix').stdout, 'com.wavecenter\n');
  assert.equal(ask('trackerPort').stdout, '\n');
  assert.match(ask('logDir').stdout, /\/loop-logs\n$/);
  assert.doesNotMatch(ask('logDir').stdout, /^~/);
  assert.equal(ask('mergePhrases').stdout, `${REAL.mergePhrases.join('\n')}\n`);
  const bad = ask('notAKey');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /usage/);
  assert.ok(Object.hasOwn(SETTINGS_KEYS, 'trackerDataDir'), 'the installer asks for trackerDataDir');
});

test('npm run wavecenter signs in through WaveCenter\'s own Doppler step, on the project and config the settings name', () => {
  const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
  const script = pkg.scripts.wavecenter;
  assert.doesNotMatch(script, /loop\//, 'no step from the old copy');
  const m = /^doppler run --project (\S+) --config (\S+) --no-check-version -- node scripts\/wavecenter_tasks\.mjs$/.exec(script);
  assert.ok(m, `the wavecenter script is a plain doppler run: ${script}`);
  assert.equal(m[1], REAL.dopplerProject);
  assert.equal(m[2], REAL.dopplerConfig);
  // The old copy's wrapper went with it (WC-289): no script uses it, and no old door is left.
  const wrapped = Object.entries(pkg.scripts).filter(([, v]) => v.includes('with_doppler')).map(([k]) => k);
  assert.deepEqual(wrapped, []);
  assert.equal(Object.hasOwn(pkg.scripts, 'clickup'), false, 'the old door is gone');
});

test("WaveCenter's own scripts import nothing from the old loop copy", () => {
  const files = [
    'scripts/wavecenter_tasks.mjs', 'scripts/project_config.mjs', 'scripts/evolution_capture.mjs', 'scripts/lib/trackerFiles.mjs',
    ...readdirSync(join(REPO, 'scripts/door')).filter((f) => f.endsWith('.mjs')).map((f) => `scripts/door/${f}`),
  ];
  for (const file of files) {
    const text = readFileSync(join(REPO, file), 'utf8');
    assert.doesNotMatch(text, /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"](?:\.\.\/)+loop\//, `${file} imports from the old copy`);
    assert.doesNotMatch(text, /['"][^'"\n]*loop\/scripts\/[^'"\n]*\.mjs['"]/, `${file} runs a script of the old copy`);
  }
});
