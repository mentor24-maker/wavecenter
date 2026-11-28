#!/usr/bin/env node
/**
 * WaveCenter's pre-merge step, wired in `spirality.project.json` as
 * `preMergeCommand`. Spirality's relay runs it once every gate says merge and
 * before `gh pr merge`, with LOOP_PR_NUMBER, LOOP_PR_URL, LOOP_HEAD_SHA,
 * LOOP_BASE_BRANCH and LOOP_TICKET_ID set, under Doppler. Exit 0 lets the
 * merge go ahead; any other exit merges nothing and leaves Dane's `merge`
 * unspent, so the relay runs it again next pass (both steps are safe to rerun).
 *
 * Two steps, in this order:
 *   1. Database (WC-164): apply the PR's new migrations to the live database
 *      (`preMergeStep` in scripts/lib/migrations.mjs).
 *   2. Account emails (WC-271): when the PR changes supabase/templates/ or
 *      supabase/config.toml, send the designs, subjects and sender name to the
 *      live Supabase project and read them back (`emailPreMergeStep` in
 *      scripts/lib/authEmails.mjs).
 * A failed database step stops before the email step.
 *
 * The relay runs it from `loop/`, so the config names it
 * `../scripts/pre_merge.mjs` (a test in migrations.test.mjs checks that path
 * resolves). This file finds the repository from its own location.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preMergeStep } from './lib/migrations.mjs';
import { emailPreMergeStep } from './lib/authEmails.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const print = ({ code, lines }) => { for (const line of lines) (code === 0 ? console.log : console.error)(line); };

const db = preMergeStep({ repoDir: REPO });
print(db);
if (db.code !== 0) {
  process.exitCode = db.code;
} else {
  let emails;
  try {
    emails = await emailPreMergeStep({ repoDir: REPO });
  } catch (e) {
    emails = { code: 1, lines: [`Account emails: the step stopped unexpectedly (${e?.name || 'error'}).`, 'This PR was NOT merged.'] };
  }
  print(emails);
  process.exitCode = emails.code;
}
