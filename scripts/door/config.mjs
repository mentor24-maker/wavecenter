/**
 * WaveCenter's own reader for its settings file, `spirality.project.json`
 * (WC-287, part of WC-278).
 *
 * WHY THIS EXISTS (Dane on WC-269, 2026-11-28): "WaveCenter gets its own
 * door, written for WaveCenter and talking to the tracker only through its
 * API, not a copy of Spirality's code." Until WC-287 the settings were read
 * by the old copy of Spirality's code (the loop folder). This file is
 * WaveCenter's, written for WaveCenter, and imports nothing from there.
 *
 * The file keeps Spirality's name and format because Spirality's relay
 * reads it too (it runs WaveCenter's merges). So this reader knows every
 * key that format has (a key it does not know is a typo, and is refused,
 * naming it), but checks closely only the keys WaveCenter's own code reads:
 * the door, the lane runners and installer (through
 * scripts/project_config.mjs), the Evolution pictures. A key WaveCenter
 * never reads is passed through as written.
 *
 * A bad value stops the caller with a message naming the key and the file,
 * so a typo never silently becomes some other project's queue or log folder.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const SETTINGS_FILE = 'spirality.project.json';

/**
 * Every key the settings format has. `kind` is how its value is checked
 * (`asWritten`: not read by WaveCenter, so not checked); `required` keys
 * must be in the file; others take `fallback` when left out. `env` names
 * the environment variable that overrides it, as Spirality's door honours.
 */
export const SETTINGS_KEYS = Object.freeze({
  // Read by WaveCenter's own code.
  projectSlug: { kind: 'slug', required: true },
  githubRepo: { kind: 'repo', required: true },
  dopplerProject: { kind: 'text', required: true },
  dopplerConfig: { kind: 'text', required: true },
  launchdPrefix: { kind: 'text', required: true },
  logDir: { kind: 'text', required: true },
  // A file (outside the repository) holding the lanes' own Doppler service token, WC-358.
  dopplerLaneTokenFile: { kind: 'text', fallback: null },
  operatorName: { kind: 'text', fallback: 'Dane' },
  operatorUserId: { kind: 'digits', fallback: null },
  machineUserId: { kind: 'digits', fallback: null },
  loopQueueListId: { kind: 'digits', fallback: null },
  mergePhrases: { kind: 'texts', fallback: Object.freeze(['merge', 'merge it', 'ship it', 'approve']) },
  legacyMachinePrefixes: { kind: 'texts', fallback: Object.freeze([]) },
  projectLanes: { kind: 'texts', fallback: Object.freeze([]) },
  tracker: { kind: 'choice', choices: ['api', 'clickup'], fallback: 'clickup' },
  trackerPrefix: { kind: 'prefix', fallback: null },
  trackerUrl: { kind: 'address', env: 'TRACKER_URL', fallback: null },
  trackerApiUrl: { kind: 'address', env: 'TRACKER_API_URL', fallback: null },
  trackerPublicUrl: { kind: 'address', fallback: null },
  trackerPort: { kind: 'port', fallback: null },
  trackerHost: { kind: 'text', fallback: '127.0.0.1' },
  trackerDataDir: { kind: 'text', fallback: null },
  preMergeCommand: { kind: 'texts', fallback: null },
  // The decision that WaveCenter runs its own lanes (WC-369). Only Spirality's tools act on it
  // (its installer then refuses WaveCenter's lanes), but it is checked here: blank would switch that off.
  ownLanes: { kind: 'text', fallback: null },
  // In the format, read only by Spirality's relay and setup.
  manifestVersion: { kind: 'asWritten', fallback: null },
  workspaceId: { kind: 'asWritten', fallback: null },
  spaceId: { kind: 'asWritten', fallback: null },
  governancePaths: { kind: 'asWritten', fallback: null },
  autoMergeLanes: { kind: 'asWritten', fallback: null },
  projectScripts: { kind: 'asWritten', fallback: null },
  trackerPageUrl: { kind: 'asWritten', fallback: null },
  tailscaleLabel: { kind: 'asWritten', fallback: null },
  tailscaleSocket: { kind: 'asWritten', fallback: null },
  busProject: { kind: 'asWritten', fallback: null },
  applicationChecks: { kind: 'asWritten', fallback: null },
  // The usage check (WC-371): the lanes' runners read it; true makes each pass check the Claude account's usage first and, at the Stop at Usage cutoff, sleep until the window resets.
  usageLimitSleep: { kind: 'asWritten', fallback: null },
});

export class SettingsError extends Error {
  constructor(message) { super(message); this.name = 'SettingsError'; }
}

/** The nearest settings file at or above `startDir`, or null. */
export function findSettingsFile(startDir = process.cwd()) {
  for (let dir = resolve(startDir); ; dir = dirname(dir)) {
    const here = join(dir, SETTINGS_FILE);
    if (existsSync(here)) return here;
    if (dirname(dir) === dir) return null;
  }
}

/** One value, checked by its kind; throws a SettingsError naming the key. */
function checked(key, value, spec, where) {
  const refuse = (want) => { throw new SettingsError(`${where}: "${key}" must be ${want}, but it is ${JSON.stringify(value)}.`); };
  switch (spec.kind) {
    case 'asWritten':
      return value;
    case 'text':
      return typeof value === 'string' && value.trim() ? value : refuse('some text');
    case 'texts':
      return Array.isArray(value) && value.every((v) => typeof v === 'string' && v.trim()) ? Object.freeze([...value]) : refuse('a list of words');
    case 'slug':
      return typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value) ? value : refuse('a short lower-case name (letters, digits, dashes)');
    case 'repo':
      return typeof value === 'string' && /^[\w.-]+\/[\w.-]+$/.test(value) ? value : refuse('a GitHub repository written owner/name');
    case 'digits':
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
      return typeof value === 'string' && /^\d+$/.test(value) ? value : refuse('a number');
    case 'prefix':
      return typeof value === 'string' && /^[A-Z][A-Z0-9]*$/.test(value) ? value : refuse('capital letters and digits, starting with a letter (like WC)');
    case 'choice':
      return spec.choices.includes(value) ? value : refuse(`one of ${spec.choices.join(', ')}`);
    case 'port': {
      const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
      return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : refuse('a port number from 1 to 65535');
    }
    case 'address': {
      let url = null;
      try { url = new URL(value); } catch { url = null; }
      // Only a bare http(s) address: no path, no query, and never a sign-in written into it.
      const bare = url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && /^\/?$/.test(url.pathname) && !url.search && !url.hash;
      if (bare) return url.origin;
      // Never repeat a sign-in someone wrote into the address.
      if (url && (url.username || url.password)) throw new SettingsError(`${where}: "${key}" must be an http or https address with no sign-in written into it (the value is not repeated here).`);
      return refuse('an http or https address with nothing after the host and port');
    }
    default:
      throw new Error(`config.mjs: "${key}" has a kind this reader does not know (${spec.kind}).`);
  }
}

/**
 * The settings, checked, with every left-out key at its fallback and the
 * environment's overrides applied. `file` only names the file in messages.
 */
export function checkSettings(raw, { file = SETTINGS_FILE, env = {} } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SettingsError(`${file}: must hold one JSON object of settings.`);
  const unknown = Object.keys(raw).filter((key) => !Object.hasOwn(SETTINGS_KEYS, key));
  if (unknown.length) throw new SettingsError(`${file}: "${unknown[0]}" is not a setting this file can have (a typo?). The settings are: ${Object.keys(SETTINGS_KEYS).join(', ')}.`);
  const out = {};
  for (const [key, spec] of Object.entries(SETTINGS_KEYS)) {
    const override = spec.env ? env[spec.env] : undefined;
    if (override !== undefined && override !== '') { out[key] = checked(key, override, spec, `${spec.env} (which overrides ${file})`); continue; }
    if (!Object.hasOwn(raw, key) || raw[key] === null) {
      if (spec.required) throw new SettingsError(`${file}: the setting "${key}" is missing.`);
      out[key] = spec.fallback;
      continue;
    }
    out[key] = checked(key, raw[key], spec, file);
  }
  if (out.tracker === 'api' && !out.trackerUrl) throw new SettingsError(`${file}: "tracker" is "api", so "trackerUrl" (the tracker's page address) is needed.`);
  if (out.trackerApiUrl == null) out.trackerApiUrl = out.trackerUrl;
  return Object.freeze(out);
}

/**
 * Find, read and check the settings file: `file` when given (relative to
 * `cwd`), else the nearest one at or above `cwd`. Throws a SettingsError
 * saying what is wrong, in plain words.
 */
export function readSettings({ file, cwd = process.cwd(), env = process.env } = {}) {
  const path = file ? resolve(cwd, String(file)) : findSettingsFile(cwd);
  if (!path) throw new SettingsError(`no ${SETTINGS_FILE} in ${resolve(cwd)} or any folder above it.`);
  let text;
  try { text = readFileSync(path, 'utf8'); } catch (err) { throw new SettingsError(`${path} could not be read (${err.code || err.message}).`); }
  let raw;
  try { raw = JSON.parse(text); } catch (err) { throw new SettingsError(`${path} is not valid JSON (${err.message}).`); }
  return checkSettings(raw, { file: path, env });
}
