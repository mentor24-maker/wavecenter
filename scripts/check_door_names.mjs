#!/usr/bin/env node
/**
 * Part of `npm run verify` (WC-288, WC-289): fails when a lane's skill,
 * CLAUDE.md or docs/LOOP_ENGINEERING.md names the old door (the `clickup`
 * npm script, removed with the old loop copy in WC-289). The lanes
 * run what the skills say, so one stray line would send a lane to a command
 * that no longer exists. Every ticket command goes through
 * `npm run wavecenter -- <command>`.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DOOR_COMMANDS } from './door/commands.mjs';
import { OLD_DOOR, oldDoorLines } from './lib/oldDoorLines.mjs';

const files = ['CLAUDE.md', 'docs/LOOP_ENGINEERING.md'];
for (const name of readdirSync('.claude/skills')) {
  const skill = join('.claude/skills', name, 'SKILL.md');
  if (existsSync(skill)) files.push(skill);
}
if (files.length <= 2) {
  console.error('check:door-names found no skills under .claude/skills/ — that is a failure, not a pass.');
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  for (const f of oldDoorLines(readFileSync(file, 'utf8'))) {
    failed += 1;
    const fix = DOOR_COMMANDS.includes(f.command)
      ? `"${f.command}" goes through WaveCenter's own door: npm run wavecenter -- ${f.command}`
      : `the old door (${OLD_DOOR}) was removed in WC-289${f.command ? `, and WaveCenter's own door has no "${f.command}"` : ''}: use npm run wavecenter (bare, it lists every command)`;
    console.error(`${file}:${f.line}: ${fix}\n    ${f.text}`);
  }
}
console.log(`check:door-names: ${files.length} file(s) read${failed ? ` — ${failed} line(s) still name the old door` : ', no line names the old door'}.`);
process.exit(failed ? 1 : 0);
