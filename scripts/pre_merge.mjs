#!/usr/bin/env node
/**
 * WaveCenter's pre-merge step, wired in `spirality.project.json` as
 * `preMergeCommand`. Spirality's relay runs it once every gate says merge and
 * before `gh pr merge`, with LOOP_PR_NUMBER, LOOP_PR_URL, LOOP_HEAD_SHA,
 * LOOP_BASE_BRANCH and LOOP_TICKET_ID set, under Doppler. Exit 0 lets the
 * merge go ahead; any other exit merges nothing and leaves Dane's `merge`
 * unspent, so the relay runs it again next pass (every step is safe to rerun).
 *
 * In this order, so nothing reaches live before every check that can fail
 * without writing has passed (WC-271 review):
 *   1. Account emails, read-only (WC-271): when the PR changes
 *      supabase/templates/ or supabase/config.toml, check the token is there
 *      and read the emails main will hold after the merge
 *      (`prepareEmailStep` in scripts/lib/authEmails.mjs). A stop here leaves
 *      live untouched: no migration, no email.
 *   2. Database (WC-164): apply the PR's new migrations to the live database
 *      (`preMergeStep` in scripts/lib/migrations.mjs).
 *   3. Account emails, the push: send them to the live Supabase project and
 *      read them back (`pushEmailStep`).
 * Each step that fails stops the ones after it.
 *
 * The relay (scripts/door/relay.mjs) runs it from `scripts/`
 * (`PRE_MERGE_CWD`), so the config names it `../scripts/pre_merge.mjs` (a
 * test in migrations.test.mjs checks that path resolves). This file finds the repository from its own location.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preMergeStep } from './lib/migrations.mjs';
import { prepareEmailStep, pushEmailStep } from './lib/authEmails.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const print = ({ code, lines }) => { for (const line of lines) (code === 0 ? console.log : console.error)(line); };

/**
 * The three steps, with each one passed in so a test can run the order with
 * fakes. Returns the exit code; prints as it goes.
 */
export async function runPreMerge({ env = process.env, prepare = prepareEmailStep, database = preMergeStep, push = pushEmailStep, out = print } = {}) {
  const pr = String(env.LOOP_PR_NUMBER || '').trim();
  const name = pr ? `PR #${pr}` : 'This PR';
  const unexpected = (e) => ({
    code: 1,
    lines: [`Account emails: the step stopped unexpectedly (${e?.name || 'error'}: ${String(e?.message || 'no message').slice(0, 200)}).`, `${name} was NOT merged.`],
  });

  let prepared;
  try { prepared = prepare({ env, repoDir: REPO }); } catch (e) { prepared = unexpected(e); }
  if (!prepared.push && prepared.code !== 0) { out(prepared); return prepared.code; }

  const db = database({ env, repoDir: REPO });
  out(db);
  if (db.code !== 0) return db.code;

  if (!prepared.push) { out(prepared); return 0; }
  let emails;
  try { emails = await push(prepared.push); } catch (e) { emails = unexpected(e); }
  out(emails);
  return emails.code;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await runPreMerge();
}
