#!/usr/bin/env node
/**
 * project_config.mjs — one project-config value, for shell scripts.
 *
 *   node scripts/project_config.mjs launchdPrefix     → com.wavecenter
 *   node scripts/project_config.mjs logDir            → the log folder, ~ expanded
 *   node scripts/project_config.mjs mergePhrases      → one phrase per line
 *
 * The installer and the lane runners are bash, so they ask this script
 * instead of carrying `com.wavecenter` and `~/loop-logs` of their own. The
 * reader is WaveCenter's own (scripts/door/config.mjs, WC-287), the same one
 * its door uses; a broken config fails here, loudly, before a plist is
 * written.
 *
 * A leading `~/` in a path-like value is expanded to the home folder, because
 * launchd gives a plist no shell to expand it with.
 */

import { homedir } from 'node:os';
import { readSettings, SettingsError, SETTINGS_KEYS } from './door/config.mjs';

const key = process.argv[2];
if (!key || key === '--help' || !Object.hasOwn(SETTINGS_KEYS, key)) {
  console.error(`usage: node scripts/project_config.mjs <key>\n  keys: ${Object.keys(SETTINGS_KEYS).join(', ')}`);
  process.exit(2);
}

let config;
try {
  config = readSettings();
} catch (err) {
  if (!(err instanceof SettingsError)) throw err;
  console.error(`project_config: the project config is not usable — ${err.message}`);
  process.exit(1);
}

const expandHome = (v) => (typeof v === 'string' && /^~(\/|$)/.test(v) ? v.replace(/^~/, homedir()) : v);
const value = config[key];
if (value == null) {
  // An optional key left out, with no default: an empty line, so a shell
  // script can test for it with [ -n "$x" ].
  process.stdout.write('\n');
} else if (Array.isArray(value)) {
  for (const v of value) process.stdout.write(`${expandHome(v)}\n`);
} else if (value && typeof value === 'object') {
  process.stdout.write(`${JSON.stringify(value)}\n`);
} else {
  process.stdout.write(`${expandHome(value)}\n`);
}
