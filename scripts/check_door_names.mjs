#!/usr/bin/env node
/**
 * Part of `npm run verify` (WC-288): fails when a lane's skill, CLAUDE.md or
 * docs/LOOP_ENGINEERING.md sends a ticket command through the old door
 * (`npm run clickup -- <command>`) that WaveCenter's own door
 * (`npm run wavecenter -- <command>`) has. The lanes run what the skills
 * say, so one stray line would quietly put a lane back on the old door.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DOOR_COMMANDS } from './door/commands.mjs';
import { oldDoorLines } from './lib/oldDoorLines.mjs';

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
  for (const f of oldDoorLines(readFileSync(file, 'utf8'), DOOR_COMMANDS)) {
    failed += 1;
    console.error(`${file}:${f.line}: "${f.command}" goes through WaveCenter's own door: npm run wavecenter -- ${f.command}\n    ${f.text}`);
  }
}
console.log(`check:door-names: ${files.length} file(s) read${failed ? ` — ${failed} line(s) still name the old door` : ', every ticket command names WaveCenter\'s own door'}.`);
process.exit(failed ? 1 : 0);
