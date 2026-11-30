/**
 * The four commands the lane runners ask WaveCenter's own door before and
 * after a pass (WC-286), written for WaveCenter and talking to the tracker
 * only through its API (scripts/door/tracker.mjs):
 *
 *   settings
 *       read-only: the tracker's Settings page for WaveCenter, one
 *       `name=value` line per control, defaults included, or nothing at all.
 *       scripts/lib/wakeSetting.mjs and scripts/lib/modelSetting.mjs read a
 *       lane's wake time and model from it. Exit 1 saying why.
 *   pause-check --lane <lane>
 *       read-only: may this lane start a pass? One line; exit 0 run, 3 paused.
 *       It fails safe: settings that cannot be read count as paused (3).
 *   wip-check
 *       read-only: may the build lane claim another ticket? One line,
 *       `room: N of CAP in flight` (exit 0) or `full: N of CAP in flight
 *       (<ids>)` (exit 3). Exit 1 when it could not tell: the pass goes on
 *       without the cap (it fails open).
 *   pass-timeout --pass <skill> [--limit <seconds>] [--snapshot <file>]
 *       a pass the time limit stopped has no report of its own, so this says
 *       on the ticket it held, in plain words, that it ran out of time and
 *       what was running when it was stopped; the comment is read back. Only
 *       the build lane keeps a record of its ticket (the claim marker), so
 *       for any other lane, or a build pass that had already handed its
 *       ticket on, it says so and writes nothing.
 *
 * Each prints the lines today's `npm run clickup -- <command>` of the same
 * name prints where the runners read them (`pass-timeout` is new: today's
 * door has no such command, and the runners log its "unknown command").
 */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { readMarker } from './claim.mjs';
import { statusOf } from './statuses.mjs';
import { runWriteCommand } from './write.mjs';

const BUILDING_STATUS = 'building';

export const LANE_COMMANDS = Object.freeze(['settings', 'pause-check', 'wip-check', 'pass-timeout']);

export const LANE_USAGE = `  settings                                             read-only: the Settings page, one name=value line each (exit 1 saying why)
  pause-check --lane <lane>                            read-only: may this lane start a pass? One line; exit 0 run, 3 paused
  wip-check                                            read-only: room under the work-in-progress cap? exit 0 room, 3 full, 1 could not tell
  pass-timeout --pass <skill> [--limit <s>] [--snapshot <file>]   say on the ticket a stopped pass held that it ran out of time`;

// ── settings ─────────────────────────────────────────────────────────────────

/**
 * The Settings page's controls from the tracker's answer: `{ ok, controls,
 * changes }` or `{ ok: false, why }`. Every control must have a name and a
 * value, or none is used: a lane that reads half a list would run on a
 * default it was told to drop.
 */
export async function readControls(tracker, project) {
  let read;
  try {
    read = await tracker.getPipelineControls(project);
  } catch (e) {
    return { ok: false, why: e.message };
  }
  if (!read.ok) return { ok: false, why: read.problem };
  const controls = read.body?.controls;
  if (!Array.isArray(controls) || !controls.length) return { ok: false, why: 'the tracker answered without any pipeline controls.' };
  if (controls.some((c) => !c || typeof c.key !== 'string' || !c.key || c.value == null)) {
    return { ok: false, why: 'the tracker answered a control without a name or a value.' };
  }
  return { ok: true, controls, changes: Array.isArray(read.body.changes) ? read.body.changes : [] };
}

export async function runSettings({ tracker, door, out, err }) {
  const read = await readControls(tracker, door.project);
  if (!read.ok) {
    err(`settings: could not read the pipeline controls, so nothing was printed: ${read.why}`);
    return 1;
  }
  for (const c of read.controls) out(`${c.key}=${c.value}`);
  const changed = read.controls.filter((c) => !c.isDefault).length;
  err(`settings: ${read.controls.length} pipeline control(s) for ${door.project}, ${changed} changed from the default.`);
  return 0;
}

// ── pause-check ──────────────────────────────────────────────────────────────

/** A lane's name as the Settings page keys it: lower-case words and hyphens. */
export const LANE_NAME = /^[a-z][a-z-]*$/;

/** An instant in Mountain time, "Nov 13, 2026, 7:30 AM MST"; null when it cannot be read. */
export function mountainTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-US', { timeZone: 'America/Denver', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}

/**
 * May `lane` start a pass? `read` is what readControls answered. Answers
 * `{ code, line }`: 0 run, 3 paused. A read that did not work, or an answer
 * with no switch for the whole pipeline or this lane, is paused, in words
 * that say why (it fails safe).
 */
export function pauseVerdict(read, lane) {
  const what = lane === 'relay' ? 'the relay pass' : `/${lane}`;
  const unreadable = (why) => ({
    code: 3,
    line: `could not read the pipeline settings, so ${what} is treated as PAUSED and not starting (it fails safe: a tracker outage pauses every lane until the tracker answers again). Reason: ${why}`,
  });
  if (!read?.ok) return unreadable(read?.why || 'unknown');
  const valueOf = (key) => read.controls.find((c) => c.key === key)?.value;
  const whole = valueOf('paused');
  const own = valueOf(`paused.${lane}`);
  if (whole == null || own == null) return unreadable(`the tracker's answer has no ${whole == null ? '"paused"' : `"paused.${lane}"`} setting`);
  const setting = whole === 'on' ? 'paused' : own === 'on' ? `paused.${lane}` : null;
  if (!setting) return { code: 0, line: `running — neither the whole pipeline nor ${lane} is paused` };
  const change = (read.changes ?? []).find((c) => c && c.setting === setting && c.to === 'on');
  const by = change?.actorName || 'someone the change log no longer names';
  const at = change ? mountainTime(change.at) : null;
  const why = setting === 'paused' ? 'the whole pipeline is paused' : `${lane} is paused`;
  return { code: 3, line: `paused by ${by} at ${at || 'a time the change log no longer shows'} — not starting ${what} (${why} on the Settings page; a pass already running finishes)` };
}

export async function runPauseCheck({ lane, tracker, door, out }) {
  const verdict = pauseVerdict(tracker ? await readControls(tracker, door.project) : { ok: false, why: 'the door could not sign in to the tracker' }, lane);
  out(verdict.line);
  return verdict.code;
}

// ── wip-check ────────────────────────────────────────────────────────────────

/** The Settings page's cap. */
export const CAP_SETTING = 'wip-cap';
/** A hand-run session may try another cap; a lane's own pass never may. */
export const CAP_ENV = 'CLAUDE_LOOP_WIP_CAP';
/** A Building ticket with a pull request, untouched this long, is a pass that died: it holds no slot. */
export const STRANDED_ENV = 'CLAUDE_LOOP_STRANDED_MINUTES';
export const STRANDED_AFTER_MS = 90 * 60 * 1000;
const IN_REVIEW = 'in review';

const wholeNumber = (raw) => (/^[0-9]+$/.test(String(raw ?? '').trim()) ? Number(String(raw).trim()) : null);

/** The cap in force: `{ cap, source }`, or `{ cap: null, why }` when it cannot be read. */
export function capInForce(read, env = process.env) {
  if (!read?.ok) return { cap: null, why: `the Settings page's cap could not be read: ${read?.why || 'unknown'}` };
  const row = read.controls.find((c) => c.key === CAP_SETTING);
  const page = wholeNumber(row?.value);
  if (page == null) return { cap: null, why: `the tracker's answer has ${row ? `"${row.value}" for` : 'no'} the "${CAP_SETTING}" setting` };
  const onLane = Boolean(String(env?.LOOP_RUNNER_PID ?? '').trim());
  const override = wholeNumber(env?.[CAP_ENV]);
  if (override != null && !onLane) return { cap: override, source: `${CAP_ENV} for this hand run (the Settings page says ${page})` };
  return { cap: page, source: 'the Settings page' };
}

export function strandedAfterMs(env = process.env) {
  const raw = String(env?.[STRANDED_ENV] ?? '').trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n * 60_000 : STRANDED_AFTER_MS;
}

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The first ticket link in a body: a tracker link, `/t/WC-<n>` (its page)
 * or `/tickets/WC-<n>` (its API) on the tracker's port, whatever the host,
 * or a ClickUp link (`app.clickup.com/t/<id>`, for older pull requests).
 * Answers the id in capitals, or null when the body links to no ticket.
 */
export function linkedTicket(body, { pageUrl, prefix = 'WC' } = {}) {
  let port = '';
  let path = '';
  try {
    const u = new URL(pageUrl);
    port = u.port;
    path = u.pathname.replace(/\/+$/, '');
  } catch { /* no address: any host without a port */ }
  const trackerId = `${escapeRe(prefix)}-\\d+(?!\\d)`;
  const portRe = port ? `:${escapeRe(port)}(?!\\d)` : '(?!:)';
  const re = new RegExp(
    `https?:\\/\\/app\\.clickup\\.com\\/t\\/(?:\\d+\\/)?((?:${trackerId}|[a-z0-9]+))`
    + `|https?:\\/\\/[^\\s/:?#<>()\\[\\]]+${portRe}${escapeRe(path)}\\/(?:t|tickets)\\/(${trackerId})`,
    'i',
  );
  const m = re.exec(String(body ?? ''));
  return m ? String(m[1] || m[2]).toUpperCase() : null;
}

/**
 * The ticket an open pull request is for, from its body, read the way
 * today's door reads it: its ticket link first (the `Ticket:` line), even
 * when another ticket is named above it; only a body with no link falls
 * back to the earliest of `ids` it names as a whole word (WC-12 is never
 * WC-123). A link to a ticket not in `ids` answers that id, which the
 * count reads as "no ticket found". Null when none.
 */
export function ticketOfPr(body, ids, { pageUrl, prefix } = {}) {
  const linked = linkedTicket(body, { pageUrl, prefix });
  if (linked) return linked;
  const text = String(body ?? '');
  let best = null;
  for (const id of ids) {
    const m = new RegExp(`(?<![A-Za-z0-9])${escapeRe(id)}(?![0-9A-Za-z])`, 'i').exec(text);
    if (m && (best == null || m.index < best.at)) best = { id, at: m.index };
  }
  return best?.id ?? null;
}

/**
 * How many tickets are in flight against the cap: each open pull request
 * whose ticket is building (a live pass: touched within the stranded time)
 * or in review, one per ticket, plus each Building ticket with no pull
 * request yet. Waiting on Dane, in Rework, Queued or Live never counts.
 * Answers `{ code, line, detail }`: 0 room, 3 full.
 */
export function wipVerdict({ tickets, prs, cap, nowMs = Date.now(), strandedMs = STRANDED_AFTER_MS, operatorName = 'Dane', pageUrl, prefix }) {
  const byId = new Map(tickets.map((t) => [String(t.id).toUpperCase(), t]));
  const ids = [...byId.keys()];
  const open = prs.filter((p) => p && typeof p === 'object' && String(p.state || 'OPEN').toUpperCase() === 'OPEN');
  const prFor = new Map();
  const tally = { held: 0, stranded: 0, rework: 0, queued: 0, live: 0, unknown: 0, other: 0, counted: 0 };
  for (const pr of open) {
    const id = ticketOfPr(pr.body, ids, { pageUrl, prefix });
    if (!id || !byId.has(id)) { tally.unknown += 1; continue; }
    if (!prFor.has(id)) prFor.set(id, pr.number);
    const t = byId.get(id);
    const s = statusOf(t);
    const updated = Date.parse(t.updatedAt ?? '');
    if (s === BUILDING_STATUS && Number.isFinite(updated) && nowMs - updated > strandedMs) tally.stranded += 1;
    else if (s === BUILDING_STATUS || s === IN_REVIEW) tally.counted += 1;
    else if (s === 'needs your input' || s === 'ready to launch') tally.held += 1;
    else if (s === 'rework') tally.rework += 1;
    else if (s === 'queued') tally.queued += 1;
    else if (s === 'live') tally.live += 1;
    else tally.other += 1;
  }
  const inFlight = [];
  for (const [id, number] of prFor) {
    const t = byId.get(id);
    const s = statusOf(t);
    const updated = Date.parse(t.updatedAt ?? '');
    const stranded = s === BUILDING_STATUS && Number.isFinite(updated) && nowMs - updated > strandedMs;
    if ((s === BUILDING_STATUS || s === IN_REVIEW) && !stranded && number != null) inFlight.push(String(t.id));
  }
  const fresh = tickets.filter((t) => statusOf(t) === BUILDING_STATUS && !prFor.has(String(t.id).toUpperCase())).map((t) => String(t.id));
  inFlight.push(...fresh);
  const full = inFlight.length >= cap;
  const line = full ? `full: ${inFlight.length} of ${cap} in flight (${inFlight.join(', ')})` : `room: ${inFlight.length} of ${cap} in flight`;
  const detail = `${inFlight.length ? `in flight: ${inFlight.join(', ')}` : 'nothing in flight'} (${fresh.length} building with no pull request yet). `
    + `Open pull requests: ${open.length}, of which ${tally.counted} count (ticket building or in review); `
    + `not counted: ${tally.held} waiting on ${operatorName}, ${tally.stranded} whose build pass died, ${tally.rework} in rework, `
    + `${tally.queued} queued, ${tally.live} already live, ${tally.unknown} with no ticket found, ${tally.other} in a status not recognised.`;
  return { code: full ? 3 : 0, line, detail };
}

/** The line for "could not tell": exit 1, and the pass goes on without the cap. */
export function unknownWip(why) {
  return { code: 1, line: `could not tell how many tickets are in flight (${why}), so the work-in-progress cap was NOT applied: the pass goes on without it.` };
}

/** The open pull requests from GitHub, through `gh`: `{ ok, prs }` or `{ ok: false, problem }`. */
export function githubOpenPrs(repo) {
  const r = spawnSync('gh', ['pr', 'list', '--repo', repo, '--state', 'open', '--json', 'number,state,body', '--limit', '500'], { encoding: 'utf8', timeout: 60_000 });
  if (r.error) return { ok: false, problem: `gh could not be run (${r.error.code || r.error.message})` };
  if (r.status !== 0) return { ok: false, problem: String(r.stderr ?? '').trim().split('\n')[0] || 'gh failed' };
  let prs;
  try { prs = JSON.parse(r.stdout); } catch { prs = null; }
  if (!Array.isArray(prs)) return { ok: false, problem: 'GitHub answered the pull request list with something that is not a list' };
  return { ok: true, prs };
}

export async function runWipCheck({ tracker, door, env, out, err, openPrs = githubOpenPrs, nowMs = Date.now() }) {
  const stop = (why) => { const v = unknownWip(why); out(v.line); return v.code; };
  if (!tracker) return stop('the door could not sign in to the tracker');
  const cap = capInForce(await readControls(tracker, door.project), env);
  if (cap.cap == null) return stop(cap.why);
  // Every ticket, closed ones too: a pull request whose ticket is Live must
  // be known as that, not as "no ticket found".
  const list = await tracker.listTickets(door.project);
  if (!list.ok || !Array.isArray(list.body?.tickets)) return stop(`the tickets could not be listed (${list.problem || 'the answer had no ticket list'})`);
  if (!door.githubRepo) return stop('spirality.project.json names no githubRepo, so the open pull requests cannot be listed');
  const prs = openPrs(door.githubRepo);
  if (!prs.ok) return stop(`GitHub's open pull requests for ${door.githubRepo} could not be listed: ${prs.problem}`);
  const verdict = wipVerdict({ tickets: list.body.tickets, prs: prs.prs, cap: cap.cap, nowMs, strandedMs: strandedAfterMs(env), operatorName: door.operatorName, pageUrl: door.pageUrl, prefix: door.prefix });
  out(verdict.line);
  err(`wip-check: cap ${cap.cap} from ${cap.source}; ${verdict.detail}`);
  return verdict.code;
}

// ── pass-timeout ─────────────────────────────────────────────────────────────

/** How many of the processes that were running the note names, and how much of each command. */
const SNAPSHOT_LINES = 5;
const COMMAND_CHARS = 160;

/**
 * A command line with anything that looks like a secret hidden: the
 * `user:password@` part of an address, the value after a secret flag given
 * with a space (`--password x`), a bearer token, a `token=`/`key=`/
 * `password=` value, or any long run of key-like
 * characters. The note goes on a ticket, so nothing secret may ride in it.
 */
export function hideSecrets(command) {
  return String(command ?? '')
    // the user:password part of an address (https://dane:ghp_x@github.com/...)
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[hidden]@')
    // a secret flag given with a space: --password hunter2, --token "abc", --api-key x
    .replace(/(--?[A-Za-z-]*(?:token|key|secret|password|passwd|pwd|auth)[A-Za-z_-]*\s+)("[^"]*"|'[^']*'|\S+)/gi, '$1[hidden]')
    .replace(/(bearer\s+)\S+/gi, '$1[hidden]')
    .replace(/((?:token|key|secret|password|passwd|pwd|auth)[A-Za-z_]*\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1[hidden]')
    // a long run of key-like characters with letters and digits both (a path has slashes, so it stays)
    .replace(/[A-Za-z0-9_\-+=.]{32,}/g, (run) => (/[0-9]/.test(run) && /[A-Za-z]/.test(run) ? '[hidden]' : run));
}

/**
 * The time limit's snapshot (scripts/run_with_time_limit.sh): one line per
 * process, `depth<TAB>pid<TAB>running-for<TAB>command`. Answers the deepest
 * few, deepest first (the deepest is what the pass was waiting on), each
 * `{ depth, ranFor, command }` with secrets hidden and the command cut short.
 */
export function readSnapshot(text) {
  const rows = String(text ?? '').split('\n').map((l) => l.split('\t')).filter((p) => p.length >= 4 && /^\d+$/.test(p[0]))
    .map(([depth, , ranFor, ...cmd]) => {
      const command = hideSecrets(cmd.join('\t').trim());
      return { depth: Number(depth), ranFor: ranFor.trim(), command: command.length > COMMAND_CHARS ? `${command.slice(0, COMMAND_CHARS)}…` : command };
    });
  return rows.sort((a, b) => b.depth - a.depth).slice(0, SNAPSHOT_LINES);
}

/** "2 hours", "90 minutes", "45 seconds" for a limit in seconds. */
export function limitWords(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return 'its time limit';
  if (s % 3600 === 0) return `${s / 3600} hour${s === 3600 ? '' : 's'}`;
  if (s % 60 === 0) return `${s / 60} minute${s === 60 ? '' : 's'}`;
  return `${s} seconds`;
}

/** The note a stopped pass leaves on its ticket, in plain words. */
export function timeoutNote({ pass, id, limit, rows, snapshotProblem }) {
  const lines = [
    `This /${pass} pass ran out of time: it was still running at its ${limitWords(limit)} limit, which a working pass never reaches, so the runner stopped it. It never wrote its own report.`,
    '',
  ];
  if (snapshotProblem) lines.push(`What it was running when it was stopped is not known: ${snapshotProblem}.`);
  else if (!rows.length) lines.push('Nothing was running under it when it was stopped: the pass itself had gone quiet.');
  else {
    lines.push('What was running when it was stopped (deepest first, with how long each had been running):');
    for (const r of rows) lines.push(`- ${r.ranFor}: \`${r.command.replace(/`/g, "'")}\``);
  }
  lines.push('', `${id} is still in Building. The next build pass hands it back (to Rework if it has a pull request, Queued if not), so nothing needs doing by hand.`);
  return lines.join('\n');
}

/**
 * Say on the ticket a stopped pass held that it ran out of time. Only a
 * build pass names its ticket (the claim marker, claim.mjs), and only while
 * that ticket is still in Building is the note true. Exit 0 written and read
 * back, or nothing to write (said why); 1 the note did not save.
 */
export async function runPassTimeout({ pass, limit, snapshotFile, passMarker, tracker, out, err, readFile = (f) => readFileSync(f, 'utf8') }) {
  const marker = passMarker?.file ? readMarker(passMarker.file) : { found: false };
  if (!marker.record) {
    out(`pass-timeout: the /${pass} pass was stopped at its time limit; ${marker.found ? `its claim marker could not be read (${marker.why})` : 'no ticket was recorded as held by it'}, so no ticket was written to.`);
    return 0;
  }
  if (marker.record.skill && marker.record.skill !== pass) {
    out(`pass-timeout: the /${pass} pass was stopped at its time limit; the claim marker is /${marker.record.skill}'s (${marker.record.task}), not this pass's, so no ticket was written to.`);
    return 0;
  }
  const id = marker.record.task;
  if (!tracker) { err(`pass-timeout: ${id} was NOT told its pass ran out of time: the door could not sign in to the tracker.`); return 1; }
  const read = await tracker.getTicket(id);
  if (!read.ok) { err(`pass-timeout: ${id} was NOT told its pass ran out of time: it could not be read (${read.problem}).`); return 1; }
  if (statusOf(read.body) !== BUILDING_STATUS) {
    out(`pass-timeout: the /${pass} pass was stopped at its time limit; ${id} is in "${read.body.status}", not Building, so it was handed on and nothing was written.`);
    return 0;
  }
  let rows = [];
  let snapshotProblem = null;
  if (!snapshotFile) snapshotProblem = 'the runner named no snapshot file';
  else {
    try { rows = readSnapshot(readFile(snapshotFile)); } catch (e) { snapshotProblem = `the snapshot could not be read (${e.code || e.message})`; }
  }
  const note = timeoutNote({ pass, id, limit, rows, snapshotProblem });
  // The door's own comment write: stamped as a machine's note, and read back.
  const said = [];
  const code = await runWriteCommand('comment', { id, body: note, tracker, out: (l) => said.push(l), err: (l) => said.push(l) });
  if (code !== 0) { err(`pass-timeout: NOT saved: the note on ${id}: ${said.join(' ') || `exit ${code}`}`); return 1; }
  out(`pass-timeout: ${id} told its /${pass} pass ran out of time (${said.join(' ')})`);
  return 0;
}
