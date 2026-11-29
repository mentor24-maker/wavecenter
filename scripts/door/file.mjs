/**
 * Filing a new ticket on WaveCenter's own door (WC-282): `task`. Every piece
 * of work starts as a WaveCenter task and then a ticket (`chat-task`, `task`,
 * `chat-record`); this is the middle step, moved off the old copy of
 * Spirality's code.
 *
 * Written for WaveCenter, talking to the tracker only through its API
 * (scripts/door/tracker.mjs). The options, the lines printed and the exit
 * codes are the ones today's `npm run clickup -- task` uses, so the later
 * switch of the skills is a change of one word:
 *
 *   task --name "..." --body-file <f|-> [--status S] [--priority p] [--tags a,b] [--id-out <file>]
 *
 *       Created task WC-<n>
 *         <trackerApiUrl>/tickets/WC-<n>
 *
 *       Verified by reading the task back:
 *         name:        ...
 *         list:        wavecenter (wavecenter)
 *         status:      queued
 *         priority:    high
 *         tags:        a, b
 *         description: <c> characters
 *
 * The ticket goes in WaveCenter's own queue and nowhere else: there is no
 * `--list`, since WaveCenter work never goes into another project's queue.
 * With no `--status` it is filed Queued. `--id-out` gets the new id (and
 * nothing else), written as soon as the tracker answers, so a caller that
 * goes on to `chat-record` has it even when a read-back check fails.
 *
 * Exit codes: 0 filed and read back; 1 the tracker refused, or the read-back
 * shows a name, status, tag or body that did not stick (CLAUDE.md rule 6: a
 * save that fails must say so; the ticket then exists and the line says
 * which); 2 usage, including Urgent without `--operator-asked`, a body with
 * a "> " blockquote line, an empty body, or a GitHub link that names a
 * branch (nothing is asked of the tracker).
 */
import { writeFileSync } from 'node:fs';
import { checkBody } from './write.mjs';

export const FILE_COMMANDS = Object.freeze(['task']);

export const FILE_USAGE = '  task --name "..." --body-file <f|-> [--status S] [--priority p] [--tags a,b] [--id-out <file>]';

/** The tracker's priorities, best first. */
export const PRIORITIES = Object.freeze(['urgent', 'high', 'normal', 'low']);

/** The status a ticket is filed in when the caller names none. */
const FILED_IN = 'queued';

/**
 * The line numbers (from 1) of "> " blockquote lines outside fenced code
 * blocks. Today's door refuses them because ClickUp deleted them silently;
 * this one keeps the same refusal so a body that works on one works on both.
 */
export function blockquoteLines(text) {
  const found = [];
  let fenced = false;
  String(text ?? '').split('\n').forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return; }
    if (!fenced && /^\s*>/.test(line)) found.push(i + 1);
  });
  return found;
}

/** `a, b ,c` as `['a', 'b', 'c']`; undefined when none was given. */
export function readTags(raw) {
  if (raw === undefined) return undefined;
  return String(raw).split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * Check everything before the tracker is asked anything. Answers
 * `{ fields }` (what to send) or `{ problem }` (exit 2).
 */
export function checkFiling({ name, body, status, priority, tags, operatorAsked }) {
  if (!String(name ?? '').trim()) return { problem: 'task: give the ticket a name with --name "...". Nothing was created.' };
  let wanted;
  if (priority !== undefined) {
    wanted = String(priority).trim().toLowerCase();
    if (!PRIORITIES.includes(wanted)) return { problem: `task: "${priority}" is not a priority; they are ${PRIORITIES.join(', ')}. Nothing was created.` };
    if (wanted === 'urgent' && !operatorAsked) {
      return {
        problem: 'Urgent is reserved for Dane, not something an agent sets on its own. File at High or below.\n'
          + 'If he explicitly asked for Urgent, add --operator-asked — your written claim, visible in the transcript.',
      };
    }
  }
  const quoted = blockquoteLines(body);
  if (quoted.length) {
    return { problem: `The body has "> " blockquote lines (${quoted.join(', ')}). ClickUp DELETES them silently. Use a fenced block. Nothing was created.` };
  }
  const checked = checkBody('task', body, 'Nothing was created.');
  if (checked.problem) return { problem: checked.problem.replace('Refusing to post an empty comment.', 'Refusing to file a ticket with an empty body.') };
  const fields = { name: String(name).trim(), description: String(body), status: status === undefined ? FILED_IN : String(status).trim() };
  if (wanted) fields.priority = wanted;
  if (tags !== undefined) fields.tags = tags;
  return { fields };
}

const lower = (v) => String(v ?? '').trim().toLowerCase();

/**
 * File the ticket, read it back, and print what was read. `fields` has
 * passed checkFiling. `door` is readDoorConfig's answer (its `project` is the
 * queue, its `apiUrl` the address the link line names).
 */
export async function runFileTicket({ fields, idOut, tracker, door, out, err, writeFile = writeFileSync }) {
  if (!door.project) { err('task: spirality.project.json names no projectSlug, so there is no queue to file in. Nothing was created.'); return 1; }
  const made = await tracker.createTicket(door.project, fields);
  if (!made.ok) { err(`\ncreate task FAILED — ${made.problem}`); return 1; }
  const id = made.body?.id;
  if (!id) { err('\ncreate task: the tracker answered without the new ticket\'s id, so it is not known to have been filed. Look on the queue page before filing it again.'); return 1; }
  if (idOut) {
    try { writeFile(idOut, String(id)); } catch (e) {
      err(`task: ${id} was filed, but its id could not be written to ${idOut} (${e.code || e.message}).`);
      return 1;
    }
  }
  out('');
  out(`Created task ${id}`);
  out(`  ${String(door.apiUrl).replace(/\/+$/, '')}/tickets/${id}`);

  const read = await tracker.getTicket(id);
  if (!read.ok) { err(`\n${id} was filed but could not be read back, so it is not known to have saved: ${read.problem}`); return 1; }
  const t = read.body;
  const tags = Array.isArray(t.tags) ? t.tags : [];
  const chars = String(t.description ?? '').length;
  out('');
  out('Verified by reading the task back:');
  out(`  name:        ${t.name}`);
  out(`  list:        ${t.project} (${t.project})`);
  out(`  status:      ${t.status}`);
  out(`  priority:    ${t.priority ?? '(none)'}`);
  out(`  tags:        ${tags.join(', ') || '(none)'}`);
  out(`  description: ${chars} characters`);

  if (lower(t.project) !== lower(door.project)) { err(`\n  FILED IN THE WRONG QUEUE: ${id} is in "${t.project}", not "${door.project}".`); return 1; }
  if (String(t.name ?? '').trim() !== fields.name) { err(`\n  NAME DID NOT STICK: asked "${fields.name}", got "${t.name}".`); return 1; }
  if (fields.tags?.length) {
    const landed = new Set(tags.map(lower));
    const missing = fields.tags.filter((w) => !landed.has(lower(w)));
    if (missing.length) { err(`\n  TAGS DID NOT STICK: [${missing.join(', ')}]`); return 1; }
  }
  if (chars === 0) { err('\n  BODY IS EMPTY — the description did not save. The task exists but is a shell.'); return 1; }
  if (String(t.description).trim() !== fields.description.trim()) {
    err(`\n  BODY DID NOT LAND INTACT: it reads back as ${String(t.description).trim().length} characters, not the ${fields.description.trim().length} sent.`);
    return 1;
  }
  if (lower(t.status) !== lower(fields.status)) { err(`\n  STATUS DID NOT STICK: asked "${fields.status}", got "${t.status}".`); return 1; }
  if (fields.priority && lower(t.priority) !== fields.priority) { err(`\n  PRIORITY DID NOT STICK: asked "${fields.priority}", got "${t.priority ?? '(none)'}".`); return 1; }
  return 0;
}
