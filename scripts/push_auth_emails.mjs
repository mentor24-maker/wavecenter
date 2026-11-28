#!/usr/bin/env node
/**
 * `npm run emails:push` and `npm run emails:check` (WC-271): WaveCenter's three
 * account emails on the live Supabase project, from this working copy.
 *
 *   push   send the subjects, designs and sender name, then read them back.
 *          For the first sync and for repairs; after that the relay pushes
 *          them on every merge that changes one (scripts/pre_merge.mjs).
 *   check  read-only: one line per field, `matches` or `DIFFERS`.
 *          Exit 0 all match, 3 something differs, 1 could not tell.
 *
 * Doppler supplies SUPABASE_ACCESS_TOKEN; it is never printed. The work is in
 * scripts/lib/authEmails.mjs.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAuthBody, checkLive, pushLive, fieldLines, scrubToken, TOKEN_SECRET, LIVE_PROJECT_REF } from './lib/authEmails.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2];
const token = String(process.env[TOKEN_SECRET] || '').trim();
const say = (line) => console.log(scrubToken(line, token));
const fail = (line) => console.error(scrubToken(line, token));

if (mode !== 'push' && mode !== 'check') {
  fail('usage: node scripts/push_auth_emails.mjs push|check');
  process.exit(1);
}

const built = buildAuthBody({ read: (path) => readFileSync(join(REPO, path), 'utf8') });
if (!built.ok) {
  fail(`emails:${mode}: ${built.error}`);
  process.exit(1);
}

const signal = AbortSignal.timeout(60 * 1000);
if (mode === 'check') {
  const r = await checkLive({ token, body: built.body, signal });
  if (!r.ok) {
    fail(`emails:check could not tell: ${r.error}`);
    process.exit(1);
  }
  say(`Live Supabase project ${LIVE_PROJECT_REF} against this working copy:`);
  for (const line of fieldLines(r.rows)) say(line);
  say(r.allMatch ? 'emails:check: the live project matches the repository.' : 'emails:check: the live project DIFFERS from the repository. `npm run emails:push` sends the repository\'s copy.');
  process.exit(r.allMatch ? 0 : 3);
}

const r = await pushLive({ token, body: built.body, signal });
if (r.rows) for (const line of fieldLines(r.rows)) say(line);
if (!r.ok) {
  fail(`emails:push FAILED: ${r.error}`);
  process.exit(1);
}
say(`emails:push: sent the three subjects, the three designs and the sender name to live Supabase project ${LIVE_PROJECT_REF}, and read every one back.`);
