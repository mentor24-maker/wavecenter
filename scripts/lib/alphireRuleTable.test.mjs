// The rule-by-rule table in docs/ALPHIRE_UX.md (WC-389, "Every rule, sections 1
// to 10") is only worth having if it stays complete and honest. This test holds
// it to four things:
//   1. every rule of the rulebook's sections 1 to 10 is in it, exactly once;
//   2. each row has one of the four statuses (Met, By hand, Exception, Open);
//   3. a "Met" row names a check file that exists, and any file named in the
//      "what checks it" column exists;
//   4. an "Open" row names the ticket that will settle it.
// The rulebook is private (never read here); the list of rule numbers below is
// the count of rules per section, so a rule added there fails here until the
// table has it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const doc = readFileSync(`${root}docs/ALPHIRE_UX.md`, 'utf8');

/** Rules per section of the rulebook, sections 1 to 10 (2 has 2.1 to 2.7). */
export const RULES_PER_SECTION = { 1: 4, 2: 7, 3: 11, 4: 6, 5: 3, 6: 10, 7: 8, 8: 10, 9: 3, 10: 10 };
export const STATUSES = ['Met', 'By hand', 'Exception', 'Open'];
export const FOLLOW_UPS = ['WC-399', 'WC-400', 'WC-401', 'WC-402', 'WC-407', 'WC-408', 'WC-409', 'WC-410', 'WC-412', 'WC-413', 'WC-415', 'WC-416'];

const expected = Object.entries(RULES_PER_SECTION).flatMap(([sec, n]) => Array.from({ length: n }, (_, i) => `${sec}.${i + 1}`));

/** The table's rows: { rule, asks, status, check, notes }. */
export function tableRows(text) {
  const start = text.indexOf('## Every rule, sections 1 to 10');
  assert.ok(start >= 0, 'docs/ALPHIRE_UX.md has no "Every rule, sections 1 to 10" section');
  const rest = text.slice(start + 3);
  const end = rest.search(/\n## /);
  const section = end < 0 ? rest : rest.slice(0, end);
  return section.split('\n').filter((l) => /^\| \d+\.\d+ \|/.test(l)).map((l) => {
    const cells = l.split('|').slice(1, -1).map((c) => c.trim());
    return { rule: cells[0], asks: cells[1], status: cells[2], check: cells[3], notes: cells[4], cells: cells.length };
  });
}

const rows = tableRows(doc);

test('the table has every rule of sections 1 to 10, once each', () => {
  const seen = rows.map((r) => r.rule);
  const dupes = seen.filter((r, i) => seen.indexOf(r) !== i);
  assert.deepEqual(dupes, [], `listed twice: ${dupes.join(', ')}`);
  const missing = expected.filter((r) => !seen.includes(r));
  assert.deepEqual(missing, [], `missing from the table: ${missing.join(', ')}`);
  const extra = seen.filter((r) => !expected.includes(r));
  assert.deepEqual(extra, [], `not a rule of sections 1 to 10 (update RULES_PER_SECTION if the rulebook grew): ${extra.join(', ')}`);
});

test('every row has five cells, a status and a plain description', () => {
  for (const r of rows) {
    assert.equal(r.cells, 5, `${r.rule}: a row has five cells`);
    assert.ok(STATUSES.includes(r.status), `${r.rule}: status "${r.status}" is none of ${STATUSES.join(', ')}`);
    assert.ok(r.asks.length > 5, `${r.rule}: say what the rule asks`);
  }
});

test('a file named in the "what checks it" column exists, and a Met row names one', () => {
  for (const r of rows) {
    const files = [...r.check.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((f) => /\.(mjs|ts|tsx|css|json)$/.test(f.replace(/\s.*$/, '')));
    for (const f of files) assert.ok(existsSync(`${root}${f.replace(/\s.*$/, '')}`), `${r.rule}: the file ${f} does not exist`);
    if (r.status === 'Met') {
      assert.ok(files.some((f) => /\.test\.(mjs|ts)$/.test(f)), `${r.rule}: Met needs a test file in its checks column`);
    }
  }
});

test('an Open row names the ticket that settles it; By hand and Exception say where it is written', () => {
  for (const r of rows) {
    if (r.status === 'Open') assert.ok(FOLLOW_UPS.some((t) => `${r.check} ${r.notes}`.includes(t)), `${r.rule}: Open needs ${FOLLOW_UPS.join(' or ')} in its notes`);
    if (r.status === 'By hand' || r.status === 'Exception') assert.ok(`${r.check}${r.notes}`.length > 8, `${r.rule}: ${r.status} needs a reason or a place`);
  }
});

test('the table check sees what it should (Alphire UX 1.4)', () => {
  assert.ok(rows.length >= 70, `only ${rows.length} rows found: the pattern no longer matches the table`);
  const parsed = tableRows('## Every rule, sections 1 to 10\n\n| 1.1 | a | Met | `x.test.mjs` | n |\n');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].status, 'Met');
});
