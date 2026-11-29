/**
 * The read commands on WaveCenter's own door (WC-279): `get`, `task-name`,
 * `comments` and `attachments`. They are what every lane runs before it
 * does anything, so they come first in moving WaveCenter off the old copy
 * of Spirality's code (WC-278's plan). Reading writes nothing to the
 * tracker; `attachments` writes only the files it saves, each checked on
 * disk after it is written.
 *
 * Written for WaveCenter, talking to the tracker only through its API
 * (scripts/door/tracker.mjs). The lines printed are the ones today's
 * `npm run clickup -- <command>` prints, because the skills read them:
 * the later switch (WC-278's plan) is then a change of one word.
 *
 * What the `pr:`, `rounds:` and `main:` lines read, from the ticket's
 * top-level comments (threaded replies are the relay's own markers, never
 * part of the trail):
 *
 *   pr:      the newest comment holding `PR opened: <GitHub PR address>`
 *   rounds:  how many comments start `REVIEW: sent back to Rework`
 *   main:    the newest `MAIN MOVED: PR #<merged> -> PR #<this> — <kind>`
 *            line about the recorded PR (none when no PR is recorded)
 */
import { mkdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

export const READ_COMMANDS = Object.freeze(['get', 'task-name', 'comments', 'attachments']);

export const READ_USAGE = `  get --task WC-<n>
  task-name --task WC-<n>
  comments --task WC-<n>
  attachments --task WC-<n> --to <folder>`;

/** The line every loop comment ends with; a comment ending in it is a machine's, not Dane's word. */
const MACHINE_TAG = '[machine]';

/** The text with markdown's backslash escapes undone (`\[machine\]` reads as `[machine]`). */
function unescaped(text) {
  return String(text ?? '').replace(/\\([[\]()*_`~#!>+\-.])/g, '$1');
}

/** The last line of `text` that is not blank, trimmed; '' when there is none. */
function lastLine(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : '';
}

/** Was this comment posted by a loop? Its last line starts with the machine tag. */
export function isMachineNote(text) {
  return lastLine(unescaped(text)).startsWith(MACHINE_TAG);
}

/** The comment as shown: its machine line taken off, the rest trimmed. */
export function withoutMachineLine(text) {
  const lines = String(text ?? '').split('\n');
  let last = lines.length - 1;
  while (last >= 0 && !lines[last].trim()) last -= 1;
  if (last >= 0 && unescaped(lines[last]).trim().startsWith(MACHINE_TAG)) return lines.slice(0, last).join('\n').trim();
  return String(text ?? '').trim();
}

/** A comment's time in milliseconds; 0 when it has none. */
const timeOf = (c) => { const t = Date.parse(c?.createdAt ?? ''); return Number.isFinite(t) ? t : 0; };

/** The ticket's top-level comments, oldest first (by time, then by number). */
export function trailOf(ticket) {
  return (ticket?.comments ?? [])
    .filter((c) => c && c.parent == null)
    .slice()
    .sort((a, b) => timeOf(a) - timeOf(b) || Number(a.id) - Number(b.id));
}

const PR_OPENED = /PR opened:\s*(https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/(\d+))/i;
const SENT_BACK = /^\s*REVIEW:\s*sent back to Rework\b/i;
const MAIN_MOVED = /^MAIN MOVED:\s*PR\s*#(\d+)\s*->\s*PR\s*#(\d+)\s*—\s*(no-overlap|same-files|conflict|cannot-tell)\b/im;

/** The newest `PR opened:` line in the trail: `{ url, number, comment }`, or null. */
export function recordedPr(trail) {
  for (const c of trail.slice().reverse()) {
    const m = PR_OPENED.exec(String(c.body ?? ''));
    if (m) return { url: m[1], number: Number(m[2]), comment: String(c.id) };
  }
  return null;
}

/** How many times review sent the ticket back. */
export function sendBacks(trail) {
  return trail.filter((c) => SENT_BACK.test(String(c.body ?? ''))).length;
}

/** The newest `MAIN MOVED:` note about PR #`prNumber`: `{ merged, kind, comment }`, or null. */
export function newestMainMoved(trail, prNumber) {
  for (const c of trail.slice().reverse()) {
    const m = MAIN_MOVED.exec(String(c.body ?? ''));
    if (m && Number(m[2]) === Number(prNumber)) return { merged: Number(m[1]), kind: m[3], comment: String(c.id) };
  }
  return null;
}

/** A time as Dane reads it, in Mountain time: `11/29, 9:21 AM`. */
export function mountainClock(iso) {
  return new Date(Date.parse(iso)).toLocaleString('en-US', {
    timeZone: 'America/Denver', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

/** One file as `get` lists it. */
export function attachmentLine(a) {
  return `${a.name} (${a.size} bytes, attachment ${a.id})`;
}

/**
 * A name to save a file under in `folder` that is not there yet and not in
 * `used`: the file's own name, then `name-2.ext`, `name-3.ext`, and so on.
 * Only the last part of the name is kept, so a file can never be saved
 * outside the folder it was asked into.
 */
export function freeName(folder, name, used) {
  let own = basename(String(name ?? '').replace(/\\/g, '/'));
  if (!own || own === '.' || own === '..') own = 'attachment';
  const ext = extname(own);
  const stem = ext ? own.slice(0, -ext.length) : own;
  for (let n = 1; ; n += 1) {
    const pick = n === 1 ? own : `${stem}-${n}${ext}`;
    if (!used.has(pick) && !existsSync(join(folder, pick))) return pick;
  }
}

/** Seat names, asked once each; a seat that cannot be read is `actor <n>`. */
export function seatNames(tracker) {
  const known = new Map();
  return async (id) => {
    if (id == null) return null;
    if (!known.has(id)) {
      const read = await tracker.getActor(id);
      known.set(id, read.ok && read.body?.name ? read.body.name : `actor ${id}`);
    }
    return known.get(id);
  };
}

/**
 * Run one read command for ticket `id`. Answers the exit code: 0 done,
 * 1 failed (the tracker could not be read, or a file did not save). Usage
 * mistakes (exit 2) are caught before this runs, in commands.mjs.
 */
export async function runReadCommand(cmd, { id, to, tracker, door, out, err, cwd = process.cwd() }) {
  if (cmd === 'attachments') return saveAttachments({ id, to, tracker, out, err, cwd });

  const read = await tracker.getTicket(id);
  if (!read.ok) { err(`${cmd}: could not read ${id}: ${read.problem}`); return 1; }
  const ticket = read.body;

  if (cmd === 'task-name') {
    const name = String(ticket.name ?? '');
    if (!name.trim()) { err(`${cmd}: ${id} has an empty name.`); return 1; }
    out(name);
    return 0;
  }

  // Half a trail that looks whole is how a reader concludes something never happened.
  if (!Array.isArray(ticket.comments)) { err(`${cmd}: ${id} came back without its comments, so its trail is unknown.`); return 1; }
  const trail = trailOf(ticket);
  const nameOf = seatNames(tracker);

  if (cmd === 'comments') {
    for (const c of trail) {
      const who = `${await nameOf(c.author) ?? '?'}${isMachineNote(c.body) ? ' [machine]' : ''}`;
      out(`[${mountainClock(c.createdAt)} MT] ${who} (${c.author ?? '?'}, comment ${c.id}):`);
      out(withoutMachineLine(c.body) || '(empty)');
      out('---');
    }
    err(`${trail.length} comment(s) on task ${id}`);
    return 0;
  }

  // get
  const pr = recordedPr(trail);
  const moved = pr ? newestMainMoved(trail, pr.number) : null;
  const assigned = ticket.assignee == null ? '(nobody)' : `${await nameOf(ticket.assignee)} (${ticket.assignee})`;
  out(`id:       ${ticket.id}`);
  out(`name:     ${ticket.name}`);
  out(`status:   ${ticket.status ?? '?'}`);
  out(`priority: ${ticket.priority || 'none'}`);
  out(`assigned: ${assigned}`);
  out(`tags:     ${(ticket.tags ?? []).join(', ') || '(none)'}`);
  out(`list:     ${ticket.project} (${ticket.project})`);
  out(`pr:       ${pr ? pr.url : '(none recorded)'}`);
  out(`rounds:   ${sendBacks(trail)} send-back(s) so far`);
  out(`main:     ${moved ? `moved — newest note: PR #${moved.merged} merged, this branch ${moved.kind} (comment ${moved.comment})` : '(no MAIN MOVED note)'}`);
  // A list that could not be read says so on its own line, never "(none)":
  // Dane's files are part of the spec. It does not stop `get`.
  const files = await tracker.listAttachments(id);
  if (!files.ok || !Array.isArray(files.body?.attachments)) {
    const why = files.ok ? 'the tracker answered without an attachment list' : files.problem;
    out(`attachments: COULD NOT BE READ (${why}); this ticket's files are unknown`);
    // Worded as today's `npm run clickup -- get` words it, so a reader of either sees the same line.
    err(`\nread the attachments FAILED — ${String(why).replace(/\.$/, '')}. The ticket may have files this pass cannot see; say so before speccing or building from it.`);
  } else if (!files.body.attachments.length) out('attachments: (none)');
  else for (const a of files.body.attachments) out(`attachments: ${attachmentLine(a)}`);
  out(`url:      ${String(door.apiUrl).replace(/\/+$/, '')}/tickets/${ticket.id}`);
  out('---');
  out(ticket.description || '(no body)');
  return 0;
}

/** `attachments`: every file saved into `to`, each checked on disk; non-zero naming any that did not save. */
async function saveAttachments({ id, to, tracker, out, err, cwd }) {
  const listed = await tracker.listAttachments(id);
  if (!listed.ok || !Array.isArray(listed.body?.attachments)) {
    err(`attachments: the list of files on ${id} COULD NOT BE READ (${listed.ok ? 'the tracker answered without an attachment list' : listed.problem}); nothing was saved.`);
    return 1;
  }
  const files = listed.body.attachments;
  if (!files.length) { out(`no attachments on ${id}; nothing to save`); return 0; }
  const folder = resolve(cwd, to);
  try {
    mkdirSync(folder, { recursive: true });
  } catch (e) {
    err(`attachments: could not make the folder ${folder} (${e.code || e.message}); nothing was saved.`);
    return 1;
  }
  const used = new Set();
  const failed = [];
  for (const a of files) {
    const got = await tracker.downloadAttachment(id, a.id);
    if (!got.ok) { failed.push(a.name); err(`NOT saved ${a.name} (attachment ${a.id}): ${got.problem}`); continue; }
    if (got.bytes.length !== Number(a.size)) {
      failed.push(a.name);
      err(`NOT saved ${a.name} (attachment ${a.id}): ${got.bytes.length} bytes arrived, the tracker lists ${a.size}`);
      continue;
    }
    const name = freeName(folder, a.name, used);
    const where = join(folder, name);
    try {
      // `wx`: never over a file already there, even one made since the name was picked.
      writeFileSync(where, got.bytes, { flag: 'wx' });
      used.add(name);
      const onDisk = statSync(where).size;
      if (onDisk !== Number(a.size)) throw new Error(`${onDisk} bytes on disk, the tracker lists ${a.size}`);
    } catch (e) {
      failed.push(a.name);
      err(`NOT saved ${a.name} (attachment ${a.id}) to ${where}: ${e.message}`);
      continue;
    }
    out(`saved ${where} (${a.size} bytes)`);
  }
  if (failed.length) {
    err(`${failed.length} of ${files.length} attachment(s) on ${id} did NOT save: ${failed.join(', ')}`);
    return 1;
  }
  err(`${files.length} attachment(s) on ${id} saved to ${folder}`);
  return 0;
}
