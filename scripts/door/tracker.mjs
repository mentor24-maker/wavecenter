/**
 * WaveCenter's own door to the tracker (WC-274, the first piece of WC-269).
 *
 * WHY THIS EXISTS (Dane on WC-269, 2026-11-28): "WaveCenter and Spirality
 * stay clearly separate: Spirality is Alphire's product, WaveCenter is the
 * DEO. WaveCenter gets its own door, written for WaveCenter and talking to
 * the tracker only through its API, not a copy of Spirality's code."
 *
 * So nothing here imports from the old copy of Spirality's code (the loop
 * folder) or copies it. It is plain `fetch` calls to the tracker's API, the address in
 * `spirality.project.json`'s `trackerApiUrl`, and only the calls WaveCenter
 * needs so far:
 *
 *   GET   /tickets/<id>                read one ticket
 *   PATCH /tickets/<id>                change it (`type`, `startedBy`, `outcome`; and, for
 *                                      WC-281, `description`, and `tags` guarded on `ifVersion`;
 *                                      and, for WC-283, `status` and `assignee`, guarded on
 *                                      `ifStatus`: a ticket no longer in that status answers 409)
 *   POST  /tickets/<id>/comments       post a note on it (WC-281), or, with `parent`, a reply
 *                                      under one of its comments (WC-291: the merge lane's marker
 *                                      under Dane's merge word)
 *   POST  /projects/<slug>/tickets     file a new ticket in one project (WC-282)
 *   GET   /projects/<slug>/tickets     every ticket in one project, closed ones too (WC-277),
 *                                      or only the open ones with `?open=true` (WC-280)
 *   GET   /tickets/<id>/attachments    the list of a ticket's files, without their bytes (WC-279)
 *   GET   /tickets/<id>/attachments/<n> one file's bytes (WC-279)
 *   GET   /actors/<n>                  who a seat is, for the name beside an assignee or comment (WC-279)
 *   GET   /pipeline-controls/<slug>    the Settings page's controls and their change log, for the
 *                                      lane runners' `settings`, `pause-check` and `wip-check` (WC-286)
 *   GET   /projects/<slug>             one project's record, for `repo-check`: is the GitHub
 *                                      repository it records the one the loops use? (WC-295)
 *
 * The token is the caller's own tracker sign-in, from Doppler. It goes in
 * the Authorization header and nowhere else: never printed, logged or
 * written to a file, and no message this file builds ever contains it.
 */
import { fileURLToPath } from 'node:url';
import { readSettings, SettingsError } from './config.mjs';

/**
 * A ticket's three class fields, with the tracker's meaning. The word shown
 * to Dane is "Type", never "Kind". Each may be none (null). An agent session
 * is never a person, so "agent" is a starter of its own.
 */
export const CLASS_FIELDS = Object.freeze({
  type: Object.freeze({
    label: 'Type', flag: 'type', plural: 'types',
    values: Object.freeze(['feature', 'fix', 'operational', 'documentation']),
  }),
  startedBy: Object.freeze({
    label: 'Started By', flag: 'started-by', plural: 'starters',
    values: Object.freeze(['operator', 'client', 'agent']),
  }),
  outcome: Object.freeze({
    label: 'How It Ended', flag: 'ended', plural: 'endings',
    values: Object.freeze(['done', 'wont-do', 'duplicate', 'test']),
    closedOnly: true,
  }),
});

/** The words that mean "clear this field". */
const NONE_WORDS = new Set(['none', 'null', '']);

/**
 * One value as the tracker keeps it: lower case, spaces and underscores as
 * hyphens, apostrophes dropped ("Won't Do" -> "wont-do"); "none" clears it.
 * Answers `{ value }` (null for none) or `{ problem }` in plain words.
 */
export function readClassValue(field, raw) {
  const spec = CLASS_FIELDS[field];
  if (!spec) return { problem: `"${field}" is not one of a ticket's class fields.` };
  const word = String(raw ?? '').trim().toLowerCase().replace(/['’]/g, '').replace(/[\s_]+/g, '-');
  if (NONE_WORDS.has(word)) return { value: null };
  if (spec.values.includes(word)) return { value: word };
  return { problem: `"${raw}" is not a ${spec.label === 'Type' ? 'type' : `"${spec.label}" value`}; the ${spec.plural} are ${spec.values.join(', ')} (or none).` };
}

/** The three lines `ticket-type` prints, `none` for an unset field. */
export function classLines(ticket) {
  return Object.entries(CLASS_FIELDS).map(([field, spec]) => `${spec.label}: ${ticket?.[field] ?? 'none'}`);
}

/**
 * The Doppler secret holding this caller's tracker token. A lane's runner
 * names its own seat in TRACKER_TOKEN_NAME; a session started by hand signs
 * in as the hand-run seat. Only a machine seat's name is accepted: the
 * operator's own sign-in (Dane's, for the page) is never borrowed.
 */
export const HAND_RUN_SECRET = 'TRACKER_TOKEN_HAND_RUN';
const OPERATOR_SECRET = 'TRACKER_TOKEN_OPERATOR';
export function tokenSecretName(env = process.env) {
  const name = env.TRACKER_TOKEN_NAME;
  if (name == null || name === '') return HAND_RUN_SECRET;
  if (!/^TRACKER_TOKEN_[A-Z][A-Z0-9_]*$/.test(name) || name === OPERATOR_SECRET || name === 'TRACKER_TOKEN_NAME') {
    throw new Error(`TRACKER_TOKEN_NAME must name a machine seat's tracker secret (like TRACKER_TOKEN_LOOP_BUILD), not "${name}".`);
  }
  return name;
}

/**
 * The project settings this door reads, from `spirality.project.json` at
 * the repository root (read and checked by WaveCenter's own reader,
 * scripts/door/config.mjs): the tracker's API address, the page address Dane
 * clicks, the ticket prefix (WC) and the project's slug on the tracker.
 */
export function readDoorConfig(file = new URL('../../spirality.project.json', import.meta.url), env = process.env) {
  let s;
  try {
    s = readSettings({ file: file instanceof URL ? fileURLToPath(file) : file, env });
  } catch (err) {
    if (err instanceof SettingsError) throw new Error(`spirality.project.json is not usable: ${err.message}`);
    throw err;
  }
  if (!s.trackerApiUrl) throw new Error('spirality.project.json names no trackerApiUrl.');
  if (!s.trackerPrefix) throw new Error('spirality.project.json names no trackerPrefix.');
  return {
    apiUrl: s.trackerApiUrl, pageUrl: s.trackerUrl || s.trackerApiUrl, prefix: s.trackerPrefix, project: s.projectSlug,
    // The tracker's public https address (WC-282): a WaveCenter task records
    // only an https ticket link, and Dane's screen shows it.
    publicUrl: s.trackerPublicUrl,
    // For `queue` and `waiting` (WC-280): the list name their summary lines
    // print, who Dane is on the tracker, his merge words, any older loop
    // tags, and the repository his pull requests live in.
    queueList: s.loopQueueListId ?? s.projectSlug,
    operatorId: s.operatorUserId == null ? null : Number(s.operatorUserId),
    operatorName: s.operatorName,
    mergeWords: [...s.mergePhrases],
    loopTags: [...s.legacyMachinePrefixes],
    githubRepo: s.githubRepo,
    // For `claim` and `pass-reconcile` (WC-285): where the lane runners keep
    // their logs and locks (scripts/loop_runner.sh).
    logDir: s.logDir,
    // For `relay` (WC-290, WC-291): the step the merge lane runs before
    // each merge, from the exact commit about to merge.
    preMergeCommand: s.preMergeCommand,
  };
}

/**
 * A ticket id from what a caller typed: `WC-12`, `wc-12`, or its page
 * (`.../t/WC-12`). Only this project's own tickets: WaveCenter work never
 * goes into another project's queue. Answers `{ id }` or `{ problem }`.
 */
export function readTicketId(raw, prefix) {
  const m = /([A-Za-z]+)-(\d+)\/?$/.exec(String(raw ?? '').trim());
  if (!m) return { problem: `"${raw ?? ''}" is not a ticket id; write it like ${prefix}-12.` };
  const id = `${m[1].toUpperCase()}-${Number(m[2])}`;
  if (m[1].toUpperCase() !== prefix) return { problem: `${id} is not a WaveCenter ticket (WaveCenter's tickets are ${prefix}-<n>).` };
  return { id };
}

/**
 * The tracker client. Every call answers `{ ok, status, body, problem }`:
 * `ok` only on a 2xx answer with a JSON body; otherwise `problem` says what
 * went wrong in plain words (the tracker's own message when it sent one).
 * One connection per request (`Connection: close`), and a write is never
 * retried, so it is never made twice.
 */
export function createTracker({ baseUrl, token, timeoutMs = 60_000, fetchImpl = fetch } = {}) {
  if (!baseUrl) throw new Error('the tracker client needs the tracker API address.');
  if (!token) throw new Error('the tracker client needs a tracker token, and none was found in this environment.');
  const base = String(baseUrl).replace(/\/+$/, '');
  const path = (id) => `/tickets/${encodeURIComponent(String(id).toUpperCase())}`;
  // How many requests this client has made, for the relay log's
  // `tracker: N request(s) this run` line (WC-294), the line the old relay wrote.
  let requests = 0;

  async function call(method, where, body) {
    requests += 1;
    let res;
    try {
      res = await fetchImpl(`${base}${where}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Connection: 'close' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(Number(timeoutMs) || 60_000),
      });
    } catch (err) {
      const why = err?.name === 'TimeoutError' ? 'it did not answer in time' : (err?.cause?.code || err?.code || 'the connection failed');
      return { ok: false, status: 0, body: null, problem: `could not reach the tracker at ${base} (${why}).` };
    }
    // The body can still break off after the headers arrive (the connection
    // drops, or the timeout fires mid-answer): say so, never crash.
    let text;
    try {
      text = await res.text();
    } catch (err) {
      return { ok: false, status: res.status, body: null, problem: `the tracker's answer did not arrive whole (${err?.name === 'TimeoutError' ? 'it did not finish in time' : (err?.cause?.code || err?.code || err?.message || 'the connection broke')}).` };
    }
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (res.ok && json && typeof json === 'object') return { ok: true, status: res.status, body: json, problem: null };
    const said = json?.message || json?.error || (res.ok ? 'its answer was not JSON' : '');
    return { ok: false, status: res.status, body: json, problem: `the tracker answered HTTP ${res.status}${said ? `: ${String(said).slice(0, 300)}` : ''}` };
  }

  /** One file's bytes: `{ ok, status, bytes, problem }`, `bytes` a Buffer only when `ok`. */
  async function bytesOf(where) {
    requests += 1;
    let res;
    try {
      res = await fetchImpl(`${base}${where}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Connection: 'close' },
        signal: AbortSignal.timeout(Number(timeoutMs) || 60_000),
      });
    } catch (err) {
      const why = err?.name === 'TimeoutError' ? 'it did not answer in time' : (err?.cause?.code || err?.code || 'the connection failed');
      return { ok: false, status: 0, bytes: null, problem: `could not reach the tracker at ${base} (${why}).` };
    }
    let bytes;
    try {
      bytes = Buffer.from(await res.arrayBuffer());
    } catch (err) {
      return { ok: false, status: res.status, bytes: null, problem: `the file did not arrive whole (${err?.name === 'TimeoutError' ? 'it did not finish in time' : (err?.cause?.code || err?.code || err?.message || 'the connection broke')}).` };
    }
    if (res.ok) return { ok: true, status: res.status, bytes, problem: null };
    let said = '';
    try { const json = JSON.parse(bytes.toString('utf8')); said = json?.message || json?.error || ''; } catch { said = ''; }
    return { ok: false, status: res.status, bytes: null, problem: `the tracker answered HTTP ${res.status}${said ? `: ${String(said).slice(0, 300)}` : ''}` };
  }

  return {
    /** How many requests this client has made so far (WC-294). */
    requestCount: () => requests,
    /** One ticket, as the tracker gives it (its fields at the top level). */
    getTicket: (id) => call('GET', path(id)),
    /** Change only the fields given; the tracker refuses any it does not allow. */
    changeTicket: (id, fields) => call('PATCH', path(id), fields),
    /**
     * File a new ticket in `project` (WC-282): `fields` is `{ name,
     * description, status, priority?, tags? }`; the answer is the ticket as
     * stored (`{ id, ... }`). Never retried, so a ticket is never filed twice.
     */
    createTicket: (project, fields) => call('POST', `/projects/${encodeURIComponent(String(project))}/tickets`, fields),
    /** Post one top-level comment; the answer is the comment as stored (`{ id, body, ... }`). */
    postComment: (id, text) => call('POST', `${path(id)}/comments`, { body: text }),
    /** Post one reply under comment `parent` on ticket `id` (WC-291); the answer is the reply as stored. */
    postReply: (id, parent, text) => call('POST', `${path(id)}/comments`, { body: text, parent: Number(parent) }),
    /** Every ticket in one project, closed (Live) ones too, or only the open ones with `{ open: true }`: `body.tickets`. */
    listTickets: (project, { open = false } = {}) => call('GET', `/projects/${encodeURIComponent(String(project))}/tickets${open ? '?open=true' : ''}`),
    /** A ticket's files, oldest first, without their bytes: `body.attachments` = `[{ id, name, size, ... }]`. */
    listAttachments: (id) => call('GET', `${path(id)}/attachments`),
    /** One of a ticket's files: `{ ok, bytes }`. */
    downloadAttachment: (id, attachment) => bytesOf(`${path(id)}/attachments/${encodeURIComponent(String(attachment))}`),
    /** One seat (`{ id, kind, name }`), by its number. */
    getActor: (actor) => call('GET', `/actors/${encodeURIComponent(String(actor))}`),
    /** One project's Settings page: `body.controls` = `[{ key, value, isDefault, ... }]`, `body.changes` its change log. */
    getPipelineControls: (project) => call('GET', `/pipeline-controls/${encodeURIComponent(String(project))}`),
    /** One project's record (`{ slug, name, repo, ... }`); `repo` is the GitHub repository it records, or none. */
    getProject: (project) => call('GET', `/projects/${encodeURIComponent(String(project))}`),
  };
}

/**
 * Set some of a ticket's class fields, then read the ticket back (CLAUDE.md
 * rule 6: a save that fails must say so). `wanted` holds only the fields to
 * write, each already read by readClassValue. Answers `{ ok: true, ticket }`,
 * or `{ ok: false, problem, field? }` naming the field whose read-back was
 * not what was written.
 */
export async function setClass(tracker, id, wanted) {
  const fields = Object.keys(wanted);
  if (!fields.length) return { ok: false, problem: 'no field to set.' };
  const wrote = await tracker.changeTicket(id, wanted);
  if (!wrote.ok) return { ok: false, problem: `NOT saved: ${id}: ${wrote.problem}` };
  const read = await tracker.getTicket(id);
  if (!read.ok) return { ok: false, problem: `${id} was written but could not be read back, so it is not known to have saved: ${read.problem}` };
  for (const field of fields) {
    const got = read.body[field] ?? null;
    if (got !== wanted[field]) {
      return {
        ok: false, field, ticket: read.body,
        problem: `NOT saved: ${id}'s ${CLASS_FIELDS[field].label} reads back as ${got ?? 'none'}, not ${wanted[field] ?? 'none'}.`,
      };
    }
  }
  return { ok: true, ticket: read.body };
}
