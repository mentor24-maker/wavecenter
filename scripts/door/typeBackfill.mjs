/**
 * Fill the Type, Started By and How It Ended of WaveCenter's older tickets
 * from one table in the repository (WC-277).
 *
 * The table, `docs/ticket-class/wavecenter.tsv`, is the record of what was
 * set and why: one row per WC ticket, tab-separated, with the columns
 *
 *   ticket  type  started-by  ended  replace  reason
 *
 * A blank cell leaves that field alone. A ticket that already holds a
 * different value keeps it unless the row's `replace` cell names that field
 * (`type`, `started-by`, `ended`, comma-separated): a value someone set on
 * purpose is never written over by accident. Lines starting with `#` are
 * notes.
 *
 * `npm run wavecenter -- type-backfill` is a dry run: it reads every ticket
 * and prints what it would change, writing nothing. With `--apply` it writes
 * each ticket that differs through the door's setClass (one write, then a
 * read-back) and prints how many were written, unchanged and refused.
 */
import { readFileSync } from 'node:fs';
import { CLASS_FIELDS, readClassValue, readTicketId, setClass } from './tracker.mjs';

export const TABLE_FILE = new URL('../../docs/ticket-class/wavecenter.tsv', import.meta.url);

/** Column name -> the field it fills. */
const COLUMNS = Object.freeze({ type: 'type', 'started-by': 'startedBy', ended: 'outcome' });
const HEADER = ['ticket', 'type', 'started-by', 'ended', 'replace', 'reason'];

/**
 * Read the table. Answers `{ rows, problems }`: each row is
 * `{ id, wanted: { field: value }, replace: Set<field>, reason, line }`,
 * and `problems` lists, in plain words with line numbers, every line that
 * could not be read. A table with any problem is not used.
 */
export function readClassTable(text, prefix) {
  const rows = [];
  const problems = [];
  const seen = new Map();
  let header = null;
  String(text ?? '').split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    if (!raw.trim() || raw.startsWith('#')) return;
    const cells = raw.split('\t');
    if (!header) {
      if (HEADER.some((name, k) => cells[k]?.trim() !== name)) {
        problems.push(`line ${line}: the header must be ${HEADER.join(', ')} (tab-separated).`);
      }
      header = cells;
      return;
    }
    const at = `line ${line}`;
    const ticket = readTicketId(cells[0], prefix);
    if (ticket.problem) { problems.push(`${at}: ${ticket.problem}`); return; }
    const id = ticket.id;
    if (seen.has(id)) { problems.push(`${at}: ${id} is already on line ${seen.get(id)}.`); return; }
    seen.set(id, line);
    const wanted = {};
    Object.entries(COLUMNS).forEach(([column, field], k) => {
      const cell = (cells[k + 1] ?? '').trim();
      if (!cell) return;
      const read = readClassValue(field, cell);
      if (read.problem) problems.push(`${at} (${id}): ${read.problem}`);
      else wanted[field] = read.value;
    });
    const replace = new Set();
    for (const word of (cells[4] ?? '').split(',').map((w) => w.trim()).filter(Boolean)) {
      if (COLUMNS[word]) replace.add(COLUMNS[word]);
      else problems.push(`${at} (${id}): "${word}" in replace is not one of ${Object.keys(COLUMNS).join(', ')}.`);
    }
    for (const field of replace) {
      if (!(field in wanted)) problems.push(`${at} (${id}): replace names ${CLASS_FIELDS[field].label} but the row gives it no value.`);
    }
    rows.push({ id, wanted, replace, reason: (cells[5] ?? '').trim(), line });
  });
  if (!header) problems.push('the table has no header line.');
  return { rows, problems };
}

/** Read the table file; a file that cannot be read is a problem, not an empty table. */
export function readClassTableFile(prefix, file = TABLE_FILE) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (err) {
    return { rows: [], problems: [`could not read the table ${file.pathname ?? file} (${err.code || err.message}).`] };
  }
  return readClassTable(text, prefix);
}

/**
 * Compare the table with the tickets as the tracker holds them. Answers one
 * entry per ticket, in ticket-number order:
 *   `{ id, action: 'change', fields }`     fields to write, all allowed
 *   `{ id, action: 'unchanged' }`          the ticket already matches
 *   `{ id, action: 'refused', why }`       the row would overwrite a value it may not,
 *                                          or set an ending on an open ticket
 *   `{ id, action: 'no-row', filed }`      a ticket the table does not cover; `filed` when it
 *                                          already carries a Type and a Started By (filed
 *                                          after the table, the WC-275 way), so nothing is missing
 *   `{ id, action: 'no-ticket' }`          a row naming no ticket
 * A refused ticket writes none of its fields, so a ticket is never half done.
 */
export function planBackfill(rows, tickets) {
  const byId = new Map(tickets.map((t) => [String(t.id).toUpperCase(), t]));
  const rowIds = new Set(rows.map((r) => r.id));
  const plan = [];
  for (const row of rows) {
    const t = byId.get(row.id);
    if (!t) { plan.push({ id: row.id, action: 'no-ticket' }); continue; }
    const fields = {};
    const blocked = [];
    for (const [field, value] of Object.entries(row.wanted)) {
      const now = t[field] ?? null;
      if (now === value) continue;
      if (now !== null && !row.replace.has(field)) {
        blocked.push(`${CLASS_FIELDS[field].label} is already ${now} (the table says ${value ?? 'none'}, without replace)`);
        continue;
      }
      if (field === 'outcome' && value !== null && t.status !== 'live') {
        blocked.push(`it is ${t.status}, not closed, so it cannot end ${value}`);
        continue;
      }
      fields[field] = value;
    }
    if (blocked.length) plan.push({ id: row.id, action: 'refused', why: blocked.join('; ') });
    else if (Object.keys(fields).length) plan.push({ id: row.id, action: 'change', fields, now: t });
    else plan.push({ id: row.id, action: 'unchanged' });
  }
  for (const t of tickets) {
    const id = String(t.id).toUpperCase();
    if (!rowIds.has(id)) plan.push({ id, action: 'no-row', filed: Boolean(t.type && t.startedBy) });
  }
  const number = (id) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);
  return plan.sort((a, b) => number(a.id) - number(b.id));
}

/** One plain line for a planned change: `WC-12: Type none -> feature, ...`. */
export function changeLine(entry) {
  const parts = Object.entries(entry.fields).map(([field, value]) =>
    `${CLASS_FIELDS[field].label} ${entry.now?.[field] ?? 'none'} -> ${value ?? 'none'}`);
  return `${entry.id}: ${parts.join(', ')}`;
}

/**
 * Run the backfill. Without `apply` nothing is written. Answers the exit
 * code: 0 when every ticket is covered and nothing failed or was refused,
 * 1 otherwise. `tracker` is the door's client; `out`/`err` take lines.
 */
export async function runBackfill({ tracker, project, prefix, rows, apply = false, out = console.log, err = console.error }) {
  const list = await tracker.listTickets(project);
  if (!list.ok || !Array.isArray(list.body?.tickets)) {
    err(`type-backfill: could not list ${project}'s tickets: ${list.problem ?? 'the answer had no ticket list'}. Nothing was written.`);
    return 1;
  }
  const tickets = list.body.tickets.filter((t) => !readTicketId(t.id, prefix).problem);
  const plan = planBackfill(rows, tickets);
  const count = { written: 0, unchanged: 0, refused: 0, failed: 0 };
  let uncovered = 0;
  for (const entry of plan) {
    if (entry.action === 'unchanged') { count.unchanged += 1; continue; }
    if (entry.action === 'no-row' && entry.filed) { count.unchanged += 1; out(`${entry.id}: not in the table, but it already has its Type and Started By; left alone.`); continue; }
    if (entry.action === 'no-row') { uncovered += 1; err(`${entry.id}: not in the table and missing its Type or Started By; add a row for it.`); continue; }
    if (entry.action === 'no-ticket') { uncovered += 1; err(`${entry.id}: the table names it, but the tracker has no such ticket.`); continue; }
    if (entry.action === 'refused') { count.refused += 1; err(`${entry.id}: refused, nothing written: ${entry.why}.`); continue; }
    if (!apply) { out(`would change ${changeLine(entry)}`); continue; }
    const result = await setClass(tracker, entry.id, entry.fields);
    if (result.ok) { count.written += 1; out(`changed ${changeLine(entry)} (read back)`); } else { count.failed += 1; err(`${entry.id}: ${result.problem}`); }
  }
  const changes = plan.filter((e) => e.action === 'change').length;
  if (apply) {
    out(`type-backfill: ${count.written} written, ${count.unchanged} unchanged, ${count.refused} refused${count.failed ? `, ${count.failed} FAILED` : ''}${uncovered ? `, ${uncovered} not covered` : ''} (${tickets.length} tickets).`);
  } else {
    out(`type-backfill (dry run, nothing written): ${changes} would change, ${count.unchanged} unchanged, ${count.refused} refused${uncovered ? `, ${uncovered} not covered` : ''} (${tickets.length} tickets). Add --apply to write.`);
  }
  return count.failed || count.refused || uncovered ? 1 : 0;
}
