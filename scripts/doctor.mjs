#!/usr/bin/env node
/**
 * `npm run doctor`: WaveCenter's own health check (WC-295). Is every key
 * WaveCenter expects in Doppler (names only, never values), and does the
 * tracker project's GitHub repository agree with `githubRepo`? The work is
 * in scripts/door/doctor.mjs; this file only reaches Doppler and the door.
 * Exit 0 when every check passed, 1 otherwise.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readSettings, SettingsError } from './door/config.mjs';
import { CONFIGS } from './lib/expectedSecrets.mjs';
import { runDoctor } from './door/doctor.mjs';

let settings;
try {
  settings = readSettings({ file: fileURLToPath(new URL('../spirality.project.json', import.meta.url)) });
} catch (e) {
  if (!(e instanceof SettingsError)) throw e;
  console.error(`doctor: the project config is not usable — ${e.message}`);
  process.exit(1);
}

/** The key NAMES one Doppler config holds (`--only-names`), never a value. */
function namesIn(project, config) {
  const r = spawnSync('doppler', [
    'secrets', '--project', project, '--config', config, '--only-names', '--json', '--no-check-version',
  ], { encoding: 'utf8' });
  if (r.error) return { error: `could not run the doppler command (${r.error.code}); is the Doppler CLI installed?` };
  let parsed;
  try { parsed = JSON.parse(r.stdout); } catch { parsed = null; }
  if (r.status !== 0 || !parsed || parsed.error) {
    return { error: (parsed && parsed.error) || r.stderr.trim() || `doppler exited ${r.status}` };
  }
  return { names: new Set(Object.keys(parsed)) };
}

/** The door's `repo-check`, under Doppler so it signs in to the tracker; its lines go straight through. */
function repoCheck() {
  const door = fileURLToPath(new URL('./wavecenter_tasks.mjs', import.meta.url));
  const r = spawnSync('doppler', [
    'run', '--project', settings.dopplerProject, '--config', settings.dopplerConfig, '--no-check-version', '--',
    process.execPath, door, 'repo-check',
  ], { encoding: 'utf8', stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.error) return { error: r.error.code || r.error.message };
  return { code: r.status };
}

const code = await runDoctor({ settings, configs: CONFIGS, namesIn, repoCheck });
process.exit(code);
