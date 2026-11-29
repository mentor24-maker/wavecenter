/**
 * The commands on WaveCenter's own door (scripts/door/tracker.mjs), run
 * through `npm run wavecenter -- <command>`:
 *
 *   ticket-type --ticket WC-<n>
 *       read-only: prints the ticket's `Type: …`, `Started By: …` and
 *       `How It Ended: …`, `none` for one that is unset.
 *   set-type --ticket WC-<n> [--type <v>] [--started-by <v>] [--ended <v>]
 *       writes only the fields given (`none` clears one), reads the ticket
 *       back, and exits 0 only when what was read back is what was written.
 *   type-backfill [--apply]
 *       fills older tickets' three fields from docs/ticket-class/wavecenter.tsv
 *       (WC-277). A dry run unless --apply; see typeBackfill.mjs.
 *   get | task-name | comments --task WC-<n>
 *   attachments --task WC-<n> --to <folder>
 *       read-only (WC-279), printing the lines today's `npm run clickup --`
 *       commands of the same names print; see read.mjs.
 *   queue [--claimable | --status S]
 *   waiting [--task WC-<n>]
 *       read-only (WC-280), the same lines and exit codes as today's
 *       commands of the same names (waiting: 0 nothing of Dane's, 3 something
 *       is his, 1 could not tell); see queue.mjs.
 *   comment | describe --task WC-<n> --body-file <f|->
 *   tag --task WC-<n> --add <name> | --remove <name>
 *       the plain writes (WC-281), each read back, with the lines and exit
 *       codes of today's commands of the same names; see write.mjs.
 *   task --name "..." --body-file <f|-> [--status S] [--priority p] [--tags a,b] [--id-out <file>]
 *       files a new ticket in WaveCenter's queue and reads it back (WC-282),
 *       with the lines and exit codes of today's `npm run clickup -- task`;
 *       see file.mjs.
 *
 * Exit codes: 0 done, 1 failed (a refused write, a read-back that does not
 * match, or a tracker that could not be reached), 2 usage (a value not on
 * the list, a missing ticket; nothing was asked of the tracker).
 */
import { CLASS_FIELDS, classLines, createTracker, readClassValue, readDoorConfig, readTicketId, setClass, tokenSecretName } from './tracker.mjs';
import { readClassTableFile, runBackfill } from './typeBackfill.mjs';
import { READ_COMMANDS, READ_USAGE, runReadCommand } from './read.mjs';
import { QUEUE_COMMANDS, QUEUE_USAGE, runQueue, runWaiting } from './queue.mjs';
import { WRITE_COMMANDS, WRITE_USAGE, checkBody, runWriteCommand } from './write.mjs';
import { FILE_COMMANDS, FILE_USAGE, checkFiling, readTags, runFileTicket } from './file.mjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const DOOR_COMMANDS = Object.freeze(['ticket-type', 'set-type', 'type-backfill', ...READ_COMMANDS, ...QUEUE_COMMANDS, ...WRITE_COMMANDS, ...FILE_COMMANDS]);

export const DOOR_USAGE = `  ticket-type --ticket WC-<n>
  set-type --ticket WC-<n> [--type <v>] [--started-by <v>] [--ended <v>]
  type-backfill [--apply]
${READ_USAGE}
${QUEUE_USAGE}
${WRITE_USAGE}
${FILE_USAGE}`;

/** The value after `--name`, or undefined; `true` when it is given with no value. */
function option(argv, name) {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}

/**
 * Run one door command. `argv` starts at the command name. Answers the exit
 * code; output goes to `out` and `err` (lines, no trailing newline).
 * `config`, `env`, `fetchImpl` and `cwd` are for the tests.
 */
export async function runDoorCommand(argv, { env = process.env, out = console.log, err = console.error, config, fetchImpl, table, cwd, prState, stdin, writeFile } = {}) {
  const [cmd] = argv;
  const usage = (why) => { err(`${cmd}: ${why}`); err(`usage: npm run wavecenter --\n${DOOR_USAGE}`); return 2; };

  let door;
  try { door = config ?? readDoorConfig(); } catch (e) { err(`${cmd}: ${e.message}`); return 1; }

  if (cmd === 'type-backfill') {
    // The table is read, and every line of it checked, before the tracker is asked anything.
    const read = table ?? readClassTableFile(door.prefix);
    if (read.problems.length) {
      for (const p of read.problems) err(`type-backfill: ${p}`);
      err('type-backfill: the table has problems, so nothing was read or written.');
      return 2;
    }
    if (!door.project) { err('type-backfill: spirality.project.json names no projectSlug.'); return 1; }
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    return runBackfill({ tracker, project: door.project, prefix: door.prefix, rows: read.rows, apply: argv.includes('--apply'), out, err });
  }

  if (QUEUE_COMMANDS.includes(cmd)) {
    // The same options as today's `npm run clickup -- queue` and `waiting`.
    let id;
    let status;
    const claimable = argv.includes('--claimable');
    if (cmd === 'queue') {
      status = option(argv, 'status');
      if (status === true) return usage('--status needs a status, like --status Queued.');
      if (claimable && status !== undefined) {
        err('--claimable and --status are two different questions; pass one.');
        return 2;
      }
    } else {
      const taskArg = option(argv, 'task');
      if (taskArg === true) return usage('name the ticket with --task WC-<n>, or leave --task off to check every ticket in his two statuses.');
      if (taskArg !== undefined) {
        const read = readTicketId(taskArg, door.prefix);
        if (read.problem) return usage(read.problem);
        id = read.id;
      }
    }
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    if (cmd === 'queue') return runQueue({ claimable, status, tracker, door, out, err });
    return runWaiting({ id, tracker, door, out, err, ...(prState ? { prState } : {}) });
  }

  if (FILE_COMMANDS.includes(cmd)) {
    // The same options as today's `npm run clickup -- task`, less --list:
    // WaveCenter files only in its own queue. Everything is checked, and the
    // body read, before the tracker is asked anything.
    const values = {};
    for (const name of ['name', 'body-file', 'status', 'priority', 'tags', 'id-out']) {
      values[name] = option(argv, name);
      if (values[name] === true) return usage(`--${name} needs a value.`);
    }
    if (argv.includes('--list')) return usage('WaveCenter files only in its own queue, so there is no --list.');
    if (values.name === undefined || values['body-file'] === undefined) return usage('give the ticket --name "..." and --body-file <f|->.');
    const file = values['body-file'];
    let body;
    try {
      body = file === '-'
        ? (stdin !== undefined ? String(stdin) : readFileSync(0, 'utf8'))
        : readFileSync(resolve(cwd ?? process.cwd(), file), 'utf8');
    } catch (e) {
      err(`${cmd}: could not read ${file === '-' ? 'standard input' : file} (${e.code || e.message}). Nothing was created.`);
      return 2;
    }
    const checked = checkFiling({
      name: values.name, body, status: values.status, priority: values.priority, tags: readTags(values.tags), operatorAsked: argv.includes('--operator-asked'),
    });
    if (checked.problem) { err(checked.problem); return 2; }
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    const idOut = values['id-out'] === undefined ? undefined : resolve(cwd ?? process.cwd(), values['id-out']);
    return runFileTicket({ fields: checked.fields, idOut, tracker, door, out, err, ...(writeFile ? { writeFile } : {}) });
  }

  if (WRITE_COMMANDS.includes(cmd)) {
    // The same options as today's `npm run clickup -- <command>`. Everything
    // is checked, and the body read, before the tracker is asked anything.
    const taskArg = option(argv, 'task');
    if (taskArg === undefined || taskArg === true) return usage('name the ticket with --task WC-<n>.');
    const read = readTicketId(taskArg, door.prefix);
    if (read.problem) return usage(read.problem);
    let body;
    let add;
    let remove;
    if (cmd === 'tag') {
      add = option(argv, 'add');
      remove = option(argv, 'remove');
      if (add === true || remove === true) return usage('--add and --remove each need a tag name.');
      if ((add === undefined) === (remove === undefined)) return usage('give one of --add <name> or --remove <name>.');
      if (!String(add ?? remove).trim()) return usage('the tag name is empty.');
    } else {
      const file = option(argv, 'body-file');
      if (file === undefined || file === true) return usage('give the text with --body-file <file>, or --body-file - to read it from standard input.');
      try {
        body = file === '-'
          ? (stdin !== undefined ? String(stdin) : readFileSync(0, 'utf8'))
          : readFileSync(resolve(cwd ?? process.cwd(), file), 'utf8');
      } catch (e) {
        err(`${cmd}: could not read ${file === '-' ? 'standard input' : file} (${e.code || e.message}). Nothing was ${cmd === 'comment' ? 'posted' : 'written'}.`);
        return 2;
      }
      const checked = checkBody(cmd, body, cmd === 'comment' ? 'Nothing was posted.' : 'Nothing was written.');
      if (checked.problem) { err(checked.problem); return 2; }
    }
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    return runWriteCommand(cmd, { id: read.id, body, add, remove, tracker, out, err });
  }

  if (READ_COMMANDS.includes(cmd)) {
    // The same option as today's `npm run clickup -- <command>`: --task.
    const taskArg = option(argv, 'task');
    if (taskArg === undefined || taskArg === true) return usage('name the ticket with --task WC-<n>.');
    const read = readTicketId(taskArg, door.prefix);
    if (read.problem) return usage(read.problem);
    const to = option(argv, 'to');
    if (cmd === 'attachments' && (to === undefined || to === true)) return usage('name the folder to save into with --to <folder>.');
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    return runReadCommand(cmd, { id: read.id, to, tracker, door, out, err, cwd });
  }

  const ticketArg = option(argv, 'ticket');
  if (ticketArg === undefined || ticketArg === true) return usage('name the ticket with --ticket WC-<n>.');
  const ticket = readTicketId(ticketArg, door.prefix);
  if (ticket.problem) return usage(ticket.problem);

  // Every value is checked before the tracker is asked anything.
  const wanted = {};
  if (cmd === 'set-type') {
    for (const [field, spec] of Object.entries(CLASS_FIELDS)) {
      const raw = option(argv, spec.flag);
      if (raw === undefined) continue;
      if (raw === true) return usage(`--${spec.flag} needs a value: ${spec.values.join(', ')} or none.`);
      const read = readClassValue(field, raw);
      if (read.problem) {
        err(`${cmd}: ${read.problem} Nothing was written.`);
        return 2;
      }
      wanted[field] = read.value;
    }
    if (!Object.keys(wanted).length) return usage('give at least one of --type, --started-by, --ended.');
  } else if (cmd !== 'ticket-type') {
    return usage(`"${cmd}" is not a door command (${DOOR_COMMANDS.join(', ')}).`);
  }

  let tracker;
  try {
    tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
  } catch (e) {
    err(`${cmd}: could not sign in to the tracker: ${e.message}`);
    return 1;
  }

  if (cmd === 'ticket-type') {
    const read = await tracker.getTicket(ticket.id);
    if (!read.ok) { err(`${cmd}: could not read ${ticket.id}: ${read.problem}`); return 1; }
    for (const line of classLines(read.body)) out(line);
    return 0;
  }

  const result = await setClass(tracker, ticket.id, wanted);
  if (!result.ok) { err(`${cmd}: ${result.problem}`); return 1; }
  out(`${ticket.id} saved and read back: ${door.pageUrl.replace(/\/+$/, '')}/t/${ticket.id}`);
  for (const line of classLines(result.ticket)) out(line);
  return 0;
}
