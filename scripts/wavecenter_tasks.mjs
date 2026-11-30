#!/usr/bin/env node
/**
 * WaveCenter's own commands: the ones that join a WaveCenter task (in the
 * Supabase database) to its ticket. Run through `npm run wavecenter -- <command>`,
 * which wraps this in `doppler run`, so the Supabase service key and the
 * tracker token reach only this process and are never printed.
 *
 * `npm run clickup` is the old copy of Spirality's ticket door
 * (loop/scripts/clickup.mjs), so WaveCenter's own commands cannot live
 * there. They live here, and since WC-282 every one of them reaches the
 * tracker through WaveCenter's own door (scripts/door/, written for
 * WaveCenter, talking to the tracker only through its API): nothing in this
 * file imports from loop/.
 *
 *   chat-task --title "..." [--notes-file <f|->] [--points n] [--priority p]
 *       loop-spec: make the WaveCenter task, owned by Dane, for work he asked
 *       for in a chat, as JSON (id, taskLine, tag). Unticked, so the hand-off
 *       lane never files it.
 *   chat-record --task <wavecenter-id> --ticket <ticket-id>
 *       loop-spec: record the ticket filed for that task, through core
 *       (exit 3: it already had one; close the duplicate ticket).
 *   handoff-next [--take]
 *       the loop-handoff lane: the next ticked WaveCenter task, as JSON
 *       (exit 0), or why there is none (exit 3). Only --take (the lane's own
 *       pass) counts as taking it.
 *   handoff-record --task <wavecenter-id> --ticket <ticket-id>
 *       record a filed ticket on its task, through core (exit 3: it already
 *       had one; close the duplicate ticket).
 *   handoff-sync
 *       finished tickets back to their tasks: Live -> done; Live with a
 *       wont-do or deferred tag, or How It Ended wont-do or duplicate (read
 *       with the ticket) -> todo, unticked, with a note. A task still linked
 *       to a ClickUp ticket from before the move is reported as failed and
 *       left alone (on 2026-11-29 there were none: WC-282).
 *   ticket-json --ticket <link|id>
 *       read-only, for the Evolution pictures (scripts/evolution_capture.mjs):
 *       the ticket's link, tags, body and comments (oldest first) as one JSON
 *       line. A tracker ticket (WC-12, or its page) is read from the tracker;
 *       a ClickUp ticket from before the move, by WaveCenter's own small
 *       ClickUp reader (scripts/door/clickupReader.mjs).
 *   ticket-type --ticket WC-<n>
 *   set-type --ticket WC-<n> [--type <v>] [--started-by <v>] [--ended <v>]
 *       read or set a ticket's Type, Started By and How It Ended, through
 *       WaveCenter's own door (scripts/door/, WC-274): written for
 *       WaveCenter, talking to the tracker only through its API, with no
 *       code from loop/. See scripts/door/commands.mjs.
 *   get | task-name | comments --task WC-<n>
 *   attachments --task WC-<n> --to <folder>
 *       read-only, through WaveCenter's own door (WC-279): the same lines
 *       and exit codes as `npm run clickup --` commands of the same names,
 *       which the skills keep using until they switch. See scripts/door/read.mjs.
 *   queue [--claimable | --status S]
 *   waiting [--task WC-<n>]
 *       read-only, through WaveCenter's own door (WC-280): the same lines
 *       and exit codes as today's `npm run clickup --` commands of the same
 *       names. See scripts/door/queue.mjs.
 *   comment | describe --task WC-<n> --body-file <f|->
 *   tag --task WC-<n> --add <name> | --remove <name>
 *       the plain writes, through WaveCenter's own door (WC-281): each is
 *       read back, with the same lines and exit codes as today's
 *       `npm run clickup --` commands of the same names (`describe` REPLACES
 *       the description). See scripts/door/write.mjs.
 *   task --name "..." --body-file <f|-> [--status S] [--priority p] [--tags a,b] [--id-out <file>]
 *       files a new ticket in WaveCenter's queue and reads it back (WC-282),
 *       with the same lines and exit codes as `npm run clickup -- task`.
 *       See scripts/door/file.mjs.
 *   status --task WC-<n> --status S [--if-status S]
 *   ask --task WC-<n> [--status S] --body-file <f|-> [--no-move]
 *       moving a ticket and handing it to Dane (WC-283): `status` refuses
 *       Dane's two statuses (those go through `ask`) and clears the
 *       assignee; `ask` checks his card before writing anything, posts it,
 *       moves the ticket into his status and assigns him. Both read back;
 *       exit 3 means --if-status did not match. See scripts/door/move.mjs.
 *   pr-opened --task WC-<n> --pr <url|number> [--human-hours <N>] [--body-file <f|->]
 *   verdict --task WC-<n> --pass|--fail --if-status "In review" [--body-file <f|->]
 *       recording a pull request and a review verdict (WC-284): `pr-opened`
 *       refuses a PR body with no link back to its ticket (exit 4) and an
 *       estimate outside 0-200 whole or half hours (exit 2); `verdict`
 *       records the verdict only (the review pass then moves the ticket with
 *       `ask` or `status`). Both read back. See scripts/door/record.mjs.
 *   claim --task WC-<n>
 *   pass-reconcile
 *       the build lane's safe claim and its hand-back of a ticket a dead
 *       pass left in Building (WC-285): the same claim marker, lines and
 *       exit codes as `npm run clickup --` commands of the same names; the
 *       hand-offs (`status`, `ask`) clear the marker. See scripts/door/claim.mjs.
 *
 * Exit codes: 0 done, 1 failed (nothing was changed), 2 usage, 3 as above.
 */
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  nextHandOff, recordHandOff, recordChatTicket, createChatTask, DANE_MEMBER_ID, serviceDb, syncBack, taskLine,
  ticketPriority as ticketPriorityOf, handOffStartedBy, ticketUrl, FROM_WAVECENTER_TAG, emptyTakes, withTake, skipLine,
} from './lib/handoff.mjs';
import { ticketRef } from './lib/ticketLinks.mjs';
import { DOOR_COMMANDS, DOOR_USAGE, RELAY_COMMANDS, runDoorCommand } from './door/commands.mjs';
import { createTracker, readDoorConfig, tokenSecretName } from './door/tracker.mjs';
import { createClickupReader } from './door/clickupReader.mjs';
import { trailOf } from './door/read.mjs';
import { CoreError, LOOP_HANDOFF_TOOL, LOOP_SPEC_TOOL } from '../core/tool.ts';

const USAGE = `usage: npm run wavecenter -- <command>
  chat-task --title "..." [--notes-file <f|->] [--points n] [--priority p]
  chat-record --task <wavecenter-id> --ticket <ticket-id>
  handoff-next [--take]
  handoff-record --task <wavecenter-id> --ticket <ticket-id>
  handoff-sync
  ticket-json --ticket <link|id>
${DOOR_USAGE}
(see the top of scripts/wavecenter_tasks.mjs for what each one does)`;

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}
function flag(name) { return process.argv.includes(`--${name}`); }
function usage() { console.error(USAGE); process.exit(2); }
function readBody(file) { return readFileSync(file === '-' ? 0 : file, 'utf8'); }

const cmd = process.argv[2];
const COMMANDS = ['chat-task', 'chat-record', 'handoff-next', 'handoff-record', 'handoff-sync', 'ticket-json', ...DOOR_COMMANDS, ...RELAY_COMMANDS];
if (!cmd || cmd === '--help' || cmd === 'help') usage();
if (!COMMANDS.includes(cmd)) {
  console.error(`Unknown command "${cmd}". The few commands not here yet (whoami, ...) are still on the old door: npm run clickup -- ${cmd}`);
  usage();
}

// WaveCenter's own door: its commands read their own settings and never
// touch the old loop/ copy's tracker code.
if (DOOR_COMMANDS.includes(cmd) || RELAY_COMMANDS.includes(cmd)) {
  const code = await runDoorCommand(process.argv.slice(2));
  await new Promise((done) => process.stdout.write('', done)); // every line out before the exit
  process.exit(code);
}

// WaveCenter's own settings (spirality.project.json), read by its own door.
let door;
try {
  door = readDoorConfig();
} catch (err) {
  console.error(`wavecenter: the project config is not usable — ${err.message}`);
  process.exit(1);
}

// A task's ticket lives in WaveCenter's queue on the tracker, the project
// `projectSlug` names. The link a task records is the tracker's public https
// address (core records only https links, and Dane's screen shows it); the
// sync and ticket-json read that and the page address both.
const QUEUE = door.project;
const TRACKER_URL = door.publicUrl;
const TRACKER_URLS = [door.publicUrl, door.pageUrl];
if (!TRACKER_URL && ['chat-record', 'handoff-record'].includes(cmd)) {
  console.error('wavecenter: NOT recorded, nothing was changed: spirality.project.json names no trackerPublicUrl, and a task records only an https ticket link.');
  process.exit(1);
}

let tracker = null;
/**
 * WaveCenter's own door to the tracker (scripts/door/tracker.mjs), signed in
 * as this caller's own seat (a lane's runner names it in TRACKER_TOKEN_NAME;
 * a hand-run session is the hand-run seat). A refused sign-in THROWS, never
 * exits, so handoff-sync logs that one task as failed and carries on with
 * the rest (review of WC-162, round 3); each command's own catch says it.
 */
function theTracker() {
  if (tracker) return tracker;
  try {
    tracker = createTracker({ baseUrl: door.apiUrl, token: process.env[tokenSecretName(process.env)], timeoutMs: process.env.TRACKER_HTTP_TIMEOUT_MS });
  } catch (err) { throw new Error(`could not sign in to the tracker: ${err.message}`); }
  return tracker;
}

/** The tracker's own ticket (How It Ended and comments included), or throws saying why it could not be read. */
async function readTicket(id) {
  const read = await theTracker().getTicket(id);
  if (!read.ok || !read.body?.id) throw new Error(`reading ticket ${id} failed: ${read.problem ?? 'the tracker answered without the ticket'}`);
  return read.body;
}

function duplicate(err, ticket) {
  console.error(`NOT recorded: ${err.message}`);
  console.error(`Ticket ${ticketUrl(ticket, TRACKER_URL)} is a duplicate. Close it: npm run clickup -- tag --task ${ticket} --add wont-do, a comment saying why, status Live, then npm run wavecenter -- set-type --ticket ${ticket} --ended duplicate.`);
  process.exit(3);
}

function db(owner) {
  try {
    return serviceDb({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY, owner });
  } catch (err) { console.error(err.message); process.exit(1); }
}

async function record(kind) {
  const task = arg('task'), ticket = arg('ticket');
  if (!task || !ticket) usage();
  const isChat = kind === 'chat';
  const database = db(isChat ? DANE_MEMBER_ID : undefined);
  let json;
  try { json = await readTicket(ticket); } catch (err) {
    console.error(`NOT recorded, and task ${task} was left as it was: ${err.message}`);
    process.exit(1);
  }
  const recordIt = isChat ? recordChatTicket : recordHandOff;
  try {
    const saved = await recordIt({
      db: database, ticket: json, taskId: task, project: QUEUE, tool: isChat ? LOOP_SPEC_TOOL : LOOP_HANDOFF_TOOL, trackerUrl: TRACKER_URL,
    });
    console.log(`Task ${task} "${saved.title}": now with AI agents, status ${saved.status}, ticket ${saved.agentTicketUrl}.`);
  } catch (err) {
    if (err instanceof CoreError && /already handed|another pass first/.test(err.message)) duplicate(err, ticket);
    console.error(`NOT recorded, and task ${task} was left as it was: ${err.message}`);
    process.exit(1);
  }
}

if (cmd === 'chat-task') {
  // Every change Dane asks for starts as a WaveCenter task (Dane, 2026-11-01:
  // "Yes, always a task"), chat requests included, so each Evolution card can
  // credit him. loop-spec makes his task, files the ticket, then records it.
  const title = arg('title');
  if (!title) usage();
  const notesFile = arg('notes-file');
  const points = arg('points') === null ? 0 : Number(arg('points'));
  let t;
  try {
    t = await createChatTask({
      db: db(DANE_MEMBER_ID), title, notes: notesFile ? readBody(notesFile) : null, points, priority: arg('priority', 'normal'), tool: LOOP_SPEC_TOOL,
    });
  } catch (err) { console.error(`NOT made, nothing was saved: ${err.message}`); process.exit(1); }
  console.log(JSON.stringify({ id: t.id, title: t.title, notes: t.notes, points: t.points, status: t.status, taskLine: taskLine(t.id), tag: FROM_WAVECENTER_TAG }, null, 2));
  console.error(`Made task ${t.id} "${t.title}" for Dane (${t.status}, ${t.points} point(s)). File its ticket, then: npm run wavecenter -- chat-record --task ${t.id} --ticket <ticket-id>`);
} else if (cmd === 'chat-record') {
  await record('chat');
} else if (cmd === 'handoff-record') {
  await record('handoff');
} else if (cmd === 'handoff-next') {
  // Which task each pass took, so one the lane keeps freezing on is skipped
  // (2026-10-30). On the Mini, beside the lane log; never on Vercel.
  const database = db();
  const logDir = process.env.LOOP_LOG_DIR || join(homedir(), 'loop-logs');
  const takesFile = join(logDir, 'wavecenter-handoff-takes.json');
  const laneLog = join(logDir, 'wavecenter-loop-handoff.log');
  let takes = emptyTakes();
  try {
    const saved = JSON.parse(readFileSync(takesFile, 'utf8'));
    if (saved && typeof saved.takes === 'object' && saved.takes) takes = saved;
    else console.error(`${takesFile} is not a record of takes; starting it afresh.`);
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`Could not read ${takesFile} (${err.message}); starting it afresh.`);
  }
  let next;
  try { next = await nextHandOff(database, takes); } catch (err) { console.error(`Could not read the ticked tasks: ${err.message}`); process.exit(1); }
  const take = flag('take');
  const lines = next.skipped.map(skipLine);
  for (const line of lines) console.error(line);
  if (take) {
    const updated = next.task ? withTake(next.takes, next.task) : next.takes;
    try {
      mkdirSync(logDir, { recursive: true });
      writeFileSync(`${takesFile}.tmp`, `${JSON.stringify(updated, null, 2)}\n`);
      renameSync(`${takesFile}.tmp`, takesFile);
    } catch (err) {
      console.error(`WARNING: this take was NOT remembered (${err.message}), so a task this pass freezes on will not be skipped next time.`);
    }
    if (lines.length) {
      const stamp = new Date().toLocaleString('en-US', { timeZone: 'America/Denver', hour12: false });
      try { appendFileSync(laneLog, lines.map((l) => `[handoff-next] ${stamp} Mountain ${l}\n`).join('')); }
      catch (err) { console.error(`Could not write the skip to ${laneLog}: ${err.message}`); }
    }
  }
  if (!next.task) { console.error(next.why); process.exit(3); }
  const t = next.task;
  console.log(JSON.stringify({
    id: t.id, title: t.title, notes: t.notes, priority: t.priority, ticketPriority: ticketPriorityOf(t),
    createdAt: t.createdAt, startedBy: handOffStartedBy(t), taskLine: taskLine(t.id), tag: FROM_WAVECENTER_TAG,
    skipped: next.skipped.map((s) => ({ id: s.task.id, title: s.task.title, takes: s.count })),
  }, null, 2));
  console.error(`${next.waiting} ticked task(s) waiting; this is the first in line${lines.length ? ` after ${lines.length} skipped` : ''}.`);
  if (!take) console.error('(Not counted as a take: only the lane\'s own pass, with --take, counts.)');
} else if (cmd === 'ticket-json') {
  const given = arg('ticket');
  if (!given) usage();
  const ref = ticketRef(given, TRACKER_URLS)
    ?? (/^[A-Za-z]+-[0-9]+$/.test(given) ? { where: 'tracker', id: given.toUpperCase() }
      : /^[A-Za-z0-9]+$/.test(given) ? { where: 'clickup', id: given } : null);
  if (!ref) { console.error(`"${given}" is not a ticket link or id this project knows.`); process.exit(2); }
  let shown;
  if (ref.where === 'clickup') {
    // A change made before the move to the tracker: its ticket is on ClickUp,
    // read by WaveCenter's own small reader (scripts/door/clickupReader.mjs).
    let reader;
    try {
      reader = createClickupReader({ token: process.env.CLICKUP_API_TOKEN, apiBase: process.env.CLICKUP_API_BASE, timeoutMs: process.env.CLICKUP_HTTP_TIMEOUT_MS });
    } catch (err) { console.error(`wavecenter: ${err.message}`); process.exit(1); }
    const read = await reader.readTicket(ref.id);
    if (!read.ok) { console.error(read.problem); process.exit(1); }
    shown = { ...read.ticket, url: ticketUrl(ref.id) };
  } else {
    let t;
    try { t = await readTicket(ref.id); } catch (err) { console.error(err.message); process.exit(1); }
    if (!Array.isArray(t.comments)) { console.error(`could not read the comments on ticket ${ref.id}: the tracker answered without them`); process.exit(1); }
    shown = {
      id: t.id,
      url: ticketUrl(t.id, TRACKER_URL),
      tags: Array.isArray(t.tags) ? t.tags : [],
      description: t.description || '',
      // Top-level comments, oldest first; `date` in milliseconds, as a string.
      comments: trailOf(t).map((c) => ({ text: c.body || '', date: String(Date.parse(c.createdAt)) })),
    };
  }
  console.log(JSON.stringify({ id: shown.id, url: shown.url, tags: shown.tags, description: shown.description, comments: shown.comments }));
} else {
  let tally;
  try {
    tally = await syncBack({ db: db(), readTicket, tool: LOOP_HANDOFF_TOOL, trackerUrls: TRACKER_URLS });
  } catch (err) { console.error(`Could not read the handed-off tasks: ${err.message}`); process.exit(1); }
  console.log(`sync: ${tally.done} done, ${tally.returned} handed back, ${tally.waiting} still with the agents, ${tally.failed} failed`);
  if (tally.failed) process.exitCode = 1;
}
