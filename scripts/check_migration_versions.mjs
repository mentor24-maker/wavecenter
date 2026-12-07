/**
 * Fails when two files in supabase/migrations/ start with the same version
 * number (WC-331). Reads file names only; part of `npm run verify`.
 */
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CLASH_FIX, MIGRATIONS_DIR, clashLines, versionClashes } from './lib/migrations.mjs';

const names = readdirSync(fileURLToPath(new URL(`../${MIGRATIONS_DIR}`, import.meta.url))).filter((n) => n.endsWith('.sql'));
const clashes = versionClashes(names);
if (clashes.length) {
  for (const line of clashLines(clashes)) console.error(`check:migration-versions: ${line}`);
  console.error(CLASH_FIX);
  process.exit(1);
}
console.log(`check:migration-versions: ${names.length} migration files, every version number used once.`);
