#!/usr/bin/env node
/**
 * The Evolution screenshot taker: a picture of what WaveCenter looked like
 * after each change merged into main, with the real tasks, members and
 * points as they stood at that moment (Dane, 2026-10-30: "Use real data. We
 * can always redact later.").
 *
 *   npm run evolution -- capture <sha>                    picture one change and record it
 *   npm run evolution -- capture <sha> --dry-run <file>   picture it into <file>; store and record nothing
 *   npm run evolution -- backfill                         every first-parent change on main, oldest first,
 *                                                         skipping ones already captured
 *   npm run evolution -- missing                          every first-parent change on main with no row
 *                                                         yet, oldest first (the Evolution lane runs this)
 *   npm run evolution -- words [--plan]                   fill Dane's words and their thread on every
 *                                                         recorded change that has none yet, from its
 *                                                         ticket, else the chat that made the ticket; no
 *                                                         pictures. --plan says what it would fill and
 *                                                         saves nothing
 *   npm run evolution -- recapture [--plan]               retake every captured change whose page the
 *                                                         current rules choose differently, and leave off
 *                                                         a picture identical to the card before it;
 *                                                         --plan says what it would do and changes nothing
 *   npm run evolution -- recapture --if-rules-changed     the same, but only when the picture rules differ
 *                                                         from the last retake's (the Evolution lane runs this)
 *   npm run evolution -- list                             one line per recorded change
 *
 * Runs on the Mac Mini only: it needs the test database (Docker), and Doppler
 * supplies the live keys. `capture` for one change:
 *
 *   1. Works out the change's page (scripts/lib/evolution.mjs, choosePage):
 *      the page it added or its title names, not the shared files. The same
 *      page as the card before it is fine (Dane: "the image itself should be
 *      unique, not the page").
 *      No app/ change, or no app yet: a text-only "no screen" row, no picture.
 *   2. Checks the change out in a temporary git worktree, installs its
 *      packages and builds it. A change that will not build or start is a
 *      "failed" row with the reason in plain words.
 *   3. Under the test database's lock (the one `npm run db:test` takes),
 *      rebuilds the test database from THAT change's migrations, then copies
 *      in the live rows as they stood at its merge time (asOf), reading live
 *      with the service key and only ever reading.
 *   4. Starts the old app against the test database ONLY: its environment is
 *      built from nothing, holds the local address and public demo key, and
 *      the run refuses an address that is not on this machine (isLocalUrl,
 *      the same guard as db:test). The old app never sees a live key.
 *   5. Signs in as Dane's member account in the local copy, takes a 1280x800
 *      screenshot with a headless browser, uploads it to the private
 *      `evolution` bucket and upserts the `evolution_entries` row on live.
 *      A picture byte-for-byte the same as the card before it is recorded as
 *      "no screen" instead (Dane, 2026-11-01: "no single screenshot should
 *      be repeated"), so the scroller leaves it off.
 *   6. Wipes the local copy (`supabase db reset`), pass or fail, so real
 *      member data does not sit in the shared test database.
 *
 * What "as they stood" can and cannot show. It is rebuilt from the columns the
 * database already keeps: members whose account was made by then; tasks made
 * by then, counted done only if `completed_at` is by then (otherwise open);
 * comments, votes, files and points (engagements) made by then; each member's
 * settings, profile and role as they are today. Nothing records deleted
 * tasks, earlier wordings of an edited title or comment, in-between statuses,
 * earlier profile names, or earlier points, so those cannot be shown: a task
 * appears with today's title and points, and a deleted one does not appear at
 * all. Attached files appear as their rows; the stored files themselves are
 * not copied, so a picture of one will not load. Columns that did not exist
 * at a change are dropped and tables that did not exist are skipped.
 *
 * `missing` is the Evolution lane's step every ten minutes, so each merge
 * gets its picture within a pass or two (scripts/evolution_lane.sh, under a
 * time limit; the relay merges, and runs no step of WaveCenter's own). Because it fills whatever has no row, a pass that was
 * skipped, failed to start or was stopped heals itself on the next one. A
 * picture that fails for a ticket the lane merged gets a `failed` row and one
 * plain comment on that ticket; the merge and the ticket's status are never
 * touched. Stopped at the time limit (SIGTERM), a capture records nothing,
 * wipes the local copy and gives the test database back, so the next pass
 * retakes it from the start.
 *
 * A broken run (RunFailed: no headless browser, test database down, a
 * missing key) stops `missing` before any picture, and on its own would only
 * reach the lane log on the Mini (2026-10-31 to 11-01: 96 passes in a row,
 * and nobody knew). So `missing` counts them in RUN_STATE, on the Mini and
 * never in the repo: the ALERT_AFTER-th in a row with the same reason files
 * one ticket with an operator card for Dane, and the first clean pass after
 * it adds one "works again" note to that ticket (nextRunState).
 *
 * Each row also keeps Dane's own words behind the change and a link to
 * where he said them (danesWords), read from its ticket through
 * `scripts/wavecenter_tasks.mjs ticket-json`: a tracker ticket (WC-<n>) from
 * the tracker, a ClickUp ticket from before the move from ClickUp. The Evolution cards show those words.
 * A ticket that cannot be read leaves them empty, and `words` fills them
 * on a later run without retaking any picture. When a ticket holds none of
 * his words, `words` also looks for the Claude Code chat that made the
 * ticket, in this machine's transcripts (CHATS), and takes the request he
 * typed there (chatWords; Dane, 2026-11-02, choosing "B" on 86bcx0aku).
 * Only `words` reads them: 3.6 GB on the Mac Mini, too slow for each pass.
 *
 * `recapture` retakes a change into a new file and only then points its row
 * at it, so a retake that fails leaves the old row and picture as they were
 * and says so (engineering rule 6).
 *
 * `recapture --if-rules-changed` is the Evolution lane's step after `missing`.
 * A merged change to the picture rules (RULES_FILE) once reached no old card
 * until a session remembered to run the retake (2026-11-01: a rules fix went
 * Live with every card unchanged). Now the lane keeps a fingerprint of the
 * rules the last successful retake used, on the Mini and never in the repo,
 * and retakes only when the rules it runs differ. A failed retake keeps the
 * old fingerprint, so the next pass tries again; the ticket of the rules
 * change gets one note when it fails and one when it works again. The scan
 * compares stored pictures only where the run made two cards neighbours, so
 * it stays inside the time limit as the cards grow. A run cut off at the
 * limit keeps every card it retook (the next pass skips those), and three
 * cut-offs running that retook nothing count as a failure. Another lane
 * holding the test database is not a failure: it waits for the next pass.
 *
 * Exit 0 = done. Exit 1 = something failed, said in plain words; a picture
 * that was not stored is never recorded as captured (engineering rule 6).
 * Exit 143 = stopped at the time limit.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync, cpSync, mkdirSync, existsSync, readdirSync, createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { createHash, randomBytes } from 'node:crypto';
import { isLocalUrl, cliError, scrub, takeTestDbLock, releaseTestDbLock, TEST_DB_LOCK } from './lib/migrations.mjs';
import { ensureTestDb, mainCheckout, projectId } from './lib/testDbStack.mjs';
import { readSettings } from './door/config.mjs';
import { addChatWords, asOf, BUCKET, captureWords, chatWords, choosePage, COPIED_TABLES, danesWords, entryRow, noTaskLine, failureComment, fillPage, typedWords, laneCapturedOnMerge, listLine, missingShas, nextRunState, parseSubject, previousCard, nextRecaptureState, recaptureDoneNote, recaptureDue, recaptureFailedComment, recoveredNote, RULES_FILE, RUN_ALERT_NAME, runAlertCard, runAlertDescription, samePage, ticketId, ticketUrl } from './lib/evolution.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
// Dane's member account, the earliest one (20261029120000_member_roles.sql makes it the first admin).
const DANE_ID = '3cb23781-b16b-4fae-93e0-85e51915641c';
const VIEWPORT = { width: 1280, height: 800 };

// Where tickets live (spirality.project.json). A PR body names its ticket by
// the tracker's page, at the local or the public address; the card records
// the public one, the only one that opens off the Mac Mini.
const PROJECT = readSettings({ cwd: REPO });
const TRACKER_URLS = PROJECT.tracker === 'api' ? [PROJECT.trackerPublicUrl, PROJECT.trackerUrl] : [];
const TICKET_LINKS = { trackerUrls: TRACKER_URLS, publicUrl: PROJECT.tracker === 'api' ? PROJECT.trackerPublicUrl : null };
const ticketOf = (url) => ticketId(url, TRACKER_URLS);
/** A tracker ticket id (WC-12), as against a ClickUp id from before the move. */
const onTracker = (task) => /^[A-Za-z]+-[0-9]+$/.test(String(task));
/** The page Dane opens for a ticket. */
const ticketPage = (task) => (onTracker(task) && PROJECT.trackerPublicUrl
  ? `${PROJECT.trackerPublicUrl.replace(/\/+$/, '')}/t/${task}` : `https://app.clickup.com/t/${task}`);

const LIVE_URL = process.env.SUPABASE_URL;
const LIVE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/** A step that failed for a reason worth recording on the change's row. */
class CaptureFailed extends Error {}
/** Something wrong with the run itself (keys, storage, the live table): stop. */
class RunFailed extends Error {}
/** The time limit stopped the run: record nothing, so the next pass retakes it. */
class Stopped extends Error {}
/** Another run held the test database: a short clash, so try again next pass. */
class Busy extends RunFailed {}

// scripts/run_with_time_limit.sh sends SIGTERM to this process and every
// child at once. A killed `npm ci` or `next build` would otherwise look like
// a change that does not build, so a stop is only noted here, and capture()
// checks it before recording anything.
let stopping = false;
process.on('SIGTERM', () => { stopping = true; });
const settle = () => new Promise((r) => setTimeout(r, 200));

function sh(cmd, args, { cwd = REPO, env, input, quiet = true } = {}) {
  const r = spawnSync(cmd, args, { cwd, env, input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: quiet ? 'pipe' : ['ignore', 'inherit', 'inherit'] });
  if (r.error) throw new RunFailed(`could not run ${cmd}: ${r.error.message}`);
  return { ok: r.status === 0, out: `${r.stdout || ''}\n${r.stderr || ''}`, stdout: r.stdout || '' };
}

function git(args) {
  const r = sh('git', ['-C', REPO, ...args]);
  if (!r.ok) throw new RunFailed(`git ${args[0]} failed: ${cliError(r.out)}`);
  return r.stdout.trim();
}

/** The last few lines of a failed step's output, for its row. */
function tail(out) {
  return scrub(String(out || '').trim().split('\n').filter(Boolean).slice(-3).join(' ')).slice(0, 300);
}

// ---------------------------------------------------------------- live (Doppler)

function requireLive() {
  if (!LIVE_URL || !LIVE_KEY) throw new RunFailed('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set; run it as `npm run evolution -- …` so Doppler supplies them.');
}

async function live(path, { method = 'GET', body, headers = {}, raw } = {}) {
  const res = await fetch(`${LIVE_URL}${path}`, {
    method,
    headers: { apikey: LIVE_KEY, Authorization: `Bearer ${LIVE_KEY}`, ...(raw ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  }).catch((err) => { throw new RunFailed(`could not reach the live database: ${err.cause?.code ?? err.message}`); });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}

/** Every row of a live table (read only), a page of 1000 at a time. */
async function liveRows(table) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const got = await live(`/rest/v1/${table}?select=*`, { headers: { Range: `${from}-${from + 999}` } });
    if (got.status >= 300) throw new RunFailed(`could not read live ${table}: HTTP ${got.status} ${JSON.stringify(got.json)}`);
    rows.push(...got.json);
    if (got.json.length < 1000) return rows;
  }
}

async function liveUsers() {
  const users = [];
  for (let page = 1; ; page += 1) {
    const got = await live(`/auth/v1/admin/users?page=${page}&per_page=1000`);
    if (got.status >= 300) throw new RunFailed(`could not read the live member list: HTTP ${got.status}`);
    users.push(...got.json.users);
    if (got.json.users.length < 1000) return users;
  }
}

let liveSnapshot = null;
/** The live rows, read once per run. */
async function liveData() {
  if (!liveSnapshot) {
    const tables = {};
    for (const t of COPIED_TABLES) tables[t] = await liveRows(t);
    liveSnapshot = { users: await liveUsers(), tables };
  }
  return liveSnapshot;
}

/**
 * Store the screenshot, then the row; read each back. Throws RunFailed on
 * any failure. Empty words and an empty task link are left out of the write,
 * so retaking a picture while ClickUp cannot be read never wipes ones already
 * stored.
 */
async function record(fullRow, pngFile, { keepOld = false } = {}) {
  const row = { ...fullRow };
  if (row.prompt == null) { delete row.prompt; delete row.thread_url; }
  if (row.task_id == null) delete row.task_id;
  else {
    // task_id links to tasks, so a ticket naming a task that is gone would
    // make the whole row's write fail. Leave the link out instead, as the
    // migration's backfill does.
    const task = await live(`/rest/v1/tasks?id=eq.${encodeURIComponent(row.task_id)}&select=id`);
    if (task.status >= 300) throw new RunFailed(`could not check WaveCenter task ${row.task_id} exists: HTTP ${task.status} ${JSON.stringify(task.json)}`);
    if (!task.json?.length) {
      console.log(`  WaveCenter task ${row.task_id} no longer exists; the card is recorded with no creator or points`);
      delete row.task_id;
    }
  }
  if (row.capture_state === 'captured') {
    const put = await live(`/storage/v1/object/${BUCKET}/${row.screenshot_path}`, {
      method: 'POST', raw: readFileSync(pngFile), headers: { 'Content-Type': 'image/png', 'x-upsert': 'true' },
    });
    if (put.status >= 300) {
      if (keepOld) throw new RunFailed(`uploading the retaken screenshot ${row.screenshot_path} failed (HTTP ${put.status} ${JSON.stringify(put.json)}); the old row and picture are left as they were`);
      const failed = { ...row, screenshot_path: null, capture_state: 'failed', failure_reason: `the screenshot was taken but could not be stored (HTTP ${put.status})` };
      await live('/rest/v1/evolution_entries?on_conflict=commit_sha', { method: 'POST', body: failed, headers: { Prefer: 'resolution=merge-duplicates' } });
      throw new RunFailed(`uploading the screenshot ${row.screenshot_path} failed: HTTP ${put.status} ${JSON.stringify(put.json)}`);
    }
  }
  const saved = await live('/rest/v1/evolution_entries?on_conflict=commit_sha', {
    method: 'POST', body: { ...row, captured_at: new Date().toISOString() }, headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
  });
  const back = Array.isArray(saved.json) ? saved.json[0] : null;
  if (saved.status >= 300 || !back || back.capture_state !== row.capture_state || back.screenshot_path !== row.screenshot_path) {
    throw new RunFailed(`writing the evolution_entries row for ${row.commit_sha.slice(0, 7)} failed: HTTP ${saved.status} ${JSON.stringify(saved.json)}`);
  }
}

/** The sha256 of a stored screenshot, or null (said in the output) when it could not be read. */
async function storedHash(path) {
  if (!path) return null;
  const res = await fetch(`${LIVE_URL}/storage/v1/object/${BUCKET}/${path}`, { headers: { apikey: LIVE_KEY, Authorization: `Bearer ${LIVE_KEY}` } }).catch(() => null);
  if (!res?.ok) {
    console.log(`  could not read the stored picture ${path} (HTTP ${res?.status ?? 'no answer'}) to compare with`);
    return null;
  }
  return sha256(Buffer.from(await res.arrayBuffer()));
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// ---------------------------------------------------------------- the test database

/**
 * The test database's address and keys. Called only while holding the test
 * database lock: a stack found stopped, mounting a deleted worktree's file, or
 * not reporting its address is restarted once from the main checkout (WC-240).
 */
function localStack() {
  const main = mainCheckout(REPO, (cmd, args, { cwd }) => spawnSync(cmd, args, { cwd, encoding: 'utf8' }));
  const stack = ensureTestDb({
    run: (cmd, args, { cwd }) => spawnSync(cmd, args, { cwd, encoding: 'utf8' }),
    exists: existsSync,
    main,
    project: projectId(readFileSync(join(main, 'supabase/config.toml'), 'utf8')),
    log: (line) => console.log(`  ${line}`),
  });
  if (!stack.ok) throw new RunFailed(`${stack.message} Start it with \`npm run db:test\`.`);
  if (stack.message) console.log(`  note — ${stack.message}`);
  const s = stack.status;
  if (!isLocalUrl(s.API_URL)) throw new RunFailed(`the test database address ${s.API_URL} is not on this machine. Refusing.`);
  return { url: s.API_URL, anon: s.ANON_KEY, service: s.SERVICE_ROLE_KEY };
}

function dbContainer() {
  const m = readFileSync(join(REPO, 'supabase/config.toml'), 'utf8').match(/^project_id\s*=\s*"([^"]+)"/m);
  return `supabase_db_${m ? m[1] : 'wavecenter'}`;
}

function psql(sql) {
  const r = sh('docker', ['exec', '-i', dbContainer(), 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qtA'], { input: sql });
  if (!r.ok) throw new CaptureFailed(`the live rows did not fit this change's database: ${tail(r.out)}`);
  return r.stdout.trim();
}

/** Rebuild the test database from `sha`'s migrations (null: this folder's own, which wipes the copy). */
function resetTestDb(sha) {
  let workdir = REPO;
  if (sha) {
    workdir = mkdtempSync(join(tmpdir(), 'wavecenter-evolution-db-'));
    mkdirSync(join(workdir, 'supabase/migrations'), { recursive: true });
    copyFileSync(join(REPO, 'supabase/config.toml'), join(workdir, 'supabase/config.toml'));
    // config.toml names files beside it (the styled emails' templates); without them the reset fails.
    if (existsSync(join(REPO, 'supabase/templates'))) cpSync(join(REPO, 'supabase/templates'), join(workdir, 'supabase/templates'), { recursive: true });
    const listed = git(['ls-tree', '--name-only', `${sha}:supabase/migrations`]).split('\n').filter((f) => f.endsWith('.sql'));
    for (const f of listed) writeFileSync(join(workdir, 'supabase/migrations', f), git(['show', `${sha}:supabase/migrations/${f}`]) + '\n');
  }
  try {
    const r = sh('supabase', ['db', 'reset', '--local', '--yes', '--workdir', workdir]);
    if (!r.ok) {
      if (sha) throw new CaptureFailed(`this change's migrations did not build the test database: ${cliError(r.out)}`);
      throw new RunFailed(`wiping the local copy failed (${cliError(r.out)}). Run \`npm run db:test\` to wipe it.`);
    }
  } finally {
    if (sha) rmSync(workdir, { recursive: true, force: true });
  }
}

/** Wipe the local copy. A stop signal can cut the wipe itself short, so then it goes once more. */
function wipe() {
  try {
    resetTestDb(null);
  } catch (err) {
    if (!stopping) throw err;
    console.log('  the stop cut the wipe short; wiping again...');
    resetTestDb(null);
  }
}

async function localCall(local, path, { method = 'GET', body, key = local.service, token = key } = {}) {
  const res = await fetch(`${local.url}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}

/** A dollar-quoted SQL literal that cannot be closed by its own contents. */
function quoted(text) {
  const tag = `j${randomBytes(6).toString('hex')}`;
  return `$${tag}$${text}$${tag}$`;
}

/**
 * Copy the live rows as they stood at `mergedAt` into the test database, and
 * return Dane's session there. Every write goes to the local stack.
 */
async function copyLive(local, mergedAt) {
  const columns = JSON.parse(psql(`select coalesce(json_object_agg(table_name, cols), '{}') from (select table_name, json_agg(column_name::text) cols from information_schema.columns where table_schema = 'public' group by table_name) x;`) || '{}');
  const { users, tables } = asOf(await liveData(), { mergedAt, columns });

  const password = randomBytes(24).toString('base64url');
  for (const u of users) {
    const made = await localCall(local, '/auth/v1/admin/users', {
      method: 'POST',
      body: { id: u.id, email: u.email, email_confirm: true, user_metadata: u.user_metadata ?? {}, ...(u.id === DANE_ID ? { password } : {}) },
    });
    if (made.status >= 300) throw new CaptureFailed(`could not copy a member into the local copy: HTTP ${made.status} ${made.json?.msg ?? ''}`);
  }

  const sql = ['begin;', 'set local session_replication_role = replica;'];
  const stamps = JSON.stringify(users.map((u) => ({ id: u.id, created_at: u.created_at })));
  sql.push(`update auth.users u set created_at = x.created_at, updated_at = x.created_at from json_to_recordset(${quoted(stamps)}) x(id uuid, created_at timestamptz) where u.id = x.id;`);
  for (const [name, rows] of Object.entries(tables)) {
    sql.push(`delete from public.${name};`);
    if (!rows.length) continue;
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].map((c) => `"${c}"`).join(', ');
    sql.push(`insert into public.${name} (${cols}) select ${cols} from json_populate_recordset(null::public.${name}, ${quoted(JSON.stringify(rows))});`);
  }
  sql.push('commit;');
  psql(sql.join('\n'));

  if (!users.some((u) => u.id === DANE_ID)) throw new CaptureFailed('Dane’s account did not exist yet at this change, so there was nobody to sign in as.');
  const dane = users.find((u) => u.id === DANE_ID);
  const signin = await localCall(local, '/auth/v1/token?grant_type=password', { method: 'POST', key: local.anon, body: { email: dane.email, password } });
  if (signin.status >= 300) throw new CaptureFailed(`could not sign in as Dane in the local copy: HTTP ${signin.status}`);
  await settleClock(local, signin.json.access_token);
  return { session: signin.json, tasks: tables.tasks || [] };
}

const CLOCK_SKEW = /issued at future/i;

/**
 * Just after `supabase db reset` restarts it, the test database's API can
 * run on a stale clock for a few seconds and refuse a just-issued sign-in as
 * "JWT issued at future" (seen 2026-10-31). Wait until it accepts one.
 */
async function settleClock(local, token) {
  for (let i = 0; i < 30; i += 1) {
    const got = await localCall(local, '/rest/v1/tasks?select=id&limit=1', { key: local.anon, token });
    if (!CLOCK_SKEW.test(JSON.stringify(got.json))) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new CaptureFailed('the test database kept refusing a fresh sign-in as issued in the future (its clock did not settle)');
}

// ---------------------------------------------------------------- the old app

/** The old app's whole environment: the local address and public demo key, nothing from Doppler. */
function appEnv(local) {
  if (!isLocalUrl(local.url)) throw new RunFailed(`refusing to start an old app against ${local.url}: not the test database on this machine.`);
  const env = { NEXT_TELEMETRY_DISABLED: '1', SUPABASE_URL: local.url, SUPABASE_ANON_KEY: local.anon };
  for (const k of ['PATH', 'HOME', 'TMPDIR', 'USER', 'LANG', 'SHELL']) if (process.env[k]) env[k] = process.env[k];
  return env;
}

/** A build environment with no keys at all. */
function buildEnv() {
  const env = { NEXT_TELEMETRY_DISABLED: '1' };
  for (const k of ['PATH', 'HOME', 'TMPDIR', 'USER', 'LANG', 'SHELL']) if (process.env[k]) env[k] = process.env[k];
  return env;
}

function freePort() {
  return new Promise((ok, no) => {
    const srv = createServer().listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => ok(port)); });
    srv.on('error', no);
  });
}

/** Check the change out and build it. Returns the folder; throws CaptureFailed. */
function buildAt(sha) {
  const dir = mkdtempSync(join(tmpdir(), `wavecenter-evolution-${sha.slice(0, 7)}-`));
  rmSync(dir, { recursive: true, force: true });
  git(['worktree', 'add', '--detach', '--force', dir, sha]);
  const env = buildEnv();
  console.log(`  installing ${sha.slice(0, 7)}'s packages...`);
  const installed = sh('npm', ['ci', '--no-audit', '--no-fund', '--prefer-offline'], { cwd: dir, env });
  if (!installed.ok) throw Object.assign(new CaptureFailed(`the app at this change would not install its packages: ${tail(installed.out)}`), { dir });
  console.log('  building it...');
  let built = sh('npx', ['next', 'build'], { cwd: dir, env });
  // Next.js 16.4.0 sometimes stops a build with a one-off upgrade notice; a second try passes.
  if (!built.ok) built = sh('npx', ['next', 'build'], { cwd: dir, env });
  if (!built.ok) throw Object.assign(new CaptureFailed(`the app at this change did not build: ${tail(built.out)}`), { dir });
  return dir;
}

function dropWorktree(dir) {
  if (!dir) return;
  sh('git', ['-C', REPO, 'worktree', 'remove', '--force', dir]);
  rmSync(dir, { recursive: true, force: true });
  sh('git', ['-C', REPO, 'worktree', 'prune']);
}

/** The session cookies the old app expects, made by that change's own @supabase/ssr. */
function sessionCookies(dir, local, session) {
  const helper = join(dir, '.evolution-session.mjs');
  writeFileSync(helper, `
import { createServerClient } from '@supabase/ssr';
const jar = new Map();
const c = createServerClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
  cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => { for (const { name, value } of l) jar.set(name, value); } },
});
const s = JSON.parse(process.env.SESSION);
const { error } = await c.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
if (error) { console.error(error.message); process.exit(1); }
console.log(JSON.stringify([...jar]));
`);
  const r = sh(process.execPath, [helper], { cwd: dir, env: { ...appEnv(local), SESSION: JSON.stringify(session) } });
  rmSync(helper, { force: true });
  if (!r.ok) throw new CaptureFailed(`could not sign in as Dane with this change's own sign-in code: ${tail(r.out)}`);
  return JSON.parse(r.stdout.trim().split('\n').at(-1));
}

async function startApp(dir, local) {
  const port = await freePort();
  const child = spawn('npx', ['next', 'start', '-H', '127.0.0.1', '-p', String(port)], { cwd: dir, env: appEnv(local), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const stop = () => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ } };
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i += 1) {
    if (child.exitCode !== null) break;
    try { await fetch(base, { redirect: 'manual' }); return { base, stop }; } catch { await new Promise((r) => setTimeout(r, 1000)); }
  }
  stop();
  throw new CaptureFailed(`the app at this change did not start: ${tail(out)}`);
}

async function screenshot({ base, page, cookies, file }) {
  const { chromium } = await import('playwright');
  let browser;
  try {
    browser = await chromium.launch();
  } catch (err) {
    throw new RunFailed(`the headless browser would not start (${String(err.message).split('\n')[0]}). Install it once with \`npx playwright install chromium-headless-shell\`.`);
  }
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    if (cookies.length) await context.addCookies(cookies.map(([name, value]) => ({ name, value, url: base })));
    const tab = await context.newPage();
    let res = null;
    for (let i = 0; i < 5; i += 1) {
      res = await tab.goto(`${base}${page}`, { waitUntil: 'networkidle', timeout: 60000 });
      if (!CLOCK_SKEW.test(await tab.content())) break;
      if (i === 4) throw new CaptureFailed('the page kept showing "JWT issued at future": the test database clock did not settle');
      await new Promise((r) => setTimeout(r, 3000));
    }
    if (!res) throw new CaptureFailed(`the page ${page} did not load`);
    if (res.status() >= 500) throw new CaptureFailed(`the page ${page} answered with a server error (HTTP ${res.status()})`);
    const landed = new URL(tab.url()).pathname;
    if (cookies.length && page !== '/sign-in' && landed === '/sign-in') throw new CaptureFailed('the old app sent the screenshot to the sign-in page: signing in as Dane did not hold');
    await tab.screenshot({ path: file });
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------- one change

/**
 * What one commit changed, and its ticket. `ticket: false` skips looking the
 * ticket up on GitHub (a network call per commit) for a caller that only
 * needs choosePage's inputs.
 */
function commitInfo(rev, { ticket: lookUp = true } = {}) {
  const sha = git(['rev-parse', `${rev}^{commit}`]);
  const [mergedAt, parents, subject] = git(['show', '-s', '--format=%cI%n%P%n%s', sha]).split('\n');
  const parent = parents.split(' ').filter(Boolean)[0];
  const changed = (parent ? git(['diff', '--name-only', parent, sha]) : git(['show', '--name-only', '--format=', sha])).split('\n').filter(Boolean);
  const added = (parent ? git(['diff', '--name-only', '--diff-filter=A', parent, sha]).split('\n').filter(Boolean) : changed);
  const files = git(['ls-tree', '-r', '--name-only', sha]).split('\n').filter(Boolean);
  const { title, prNumber } = parseSubject(subject);
  let ticket = ticketUrl(git(['show', '-s', '--format=%b', sha]), TICKET_LINKS);
  if (!ticket && prNumber && lookUp) {
    const pr = sh('gh', ['pr', 'view', String(prNumber), '--json', 'body', '-q', '.body']);
    if (pr.ok) ticket = ticketUrl(pr.stdout, TICKET_LINKS);
  }
  return { sha, mergedAt, title, prNumber, ticketUrl: ticket, changed, added, files };
}

/**
 * Dane's words behind a change, from its ticket: { prompt, threadUrl, taskId }, all
 * null when the ticket holds none, or null when the ticket could not be read
 * (said in the output, never recorded as "none"). `noTask` is the line that
 * names a ticket with no WaveCenter task behind it (noTaskLine), else null.
 */
function ticketWords(url) {
  const task = ticketOf(url);
  if (!task) return { prompt: null, threadUrl: null, taskId: null, noTask: noTaskLine(null) };
  const got = sh(process.execPath, [join(REPO, 'scripts/wavecenter_tasks.mjs'), 'ticket-json', '--ticket', url]);
  const json = got.ok ? got.stdout.trim().split('\n').filter((l) => l.startsWith('{')).at(-1) : null;
  if (!json) {
    console.log(`  could not read ticket ${task} for Dane's words: ${tail(got.out)}`);
    return null;
  }
  try {
    const ticket = JSON.parse(json);
    return { ...danesWords(ticket), noTask: noTaskLine(ticket, url) };
  } catch (err) {
    console.log(`  could not read ticket ${task} for Dane's words: ${err.message}`);
    return null;
  }
}

/** Where Claude Code keeps every chat on this machine, one folder per project, one .jsonl file per chat. */
const CHATS = join(homedir(), '.claude/projects');

/**
 * Dane's words behind each ticket in `wanted` (a Set of ids) from the chat
 * on this machine that made it: Map id -> words, or null when a loop made it.
 * A ticket made before the transcripts begin, or on another machine, is
 * absent. Every project's folder is read, since ticket ids never repeat. Only
 * lines that could matter are parsed: a ticket being made, or a person's turn.
 * `typed` counts the chats in which somebody typed at all.
 */
async function chatTicketWords(wanted) {
  const found = new Map();
  let chats = 0, typed = 0;
  const folders = existsSync(CHATS) ? readdirSync(CHATS, { withFileTypes: true }).filter((d) => d.isDirectory()) : [];
  for (const folder of folders) {
    const dir = join(CHATS, folder.name);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
      chats += 1;
      const entries = [];
      for await (const line of createInterface({ input: createReadStream(join(dir, file)), crlfDelay: Infinity })) {
        if (!line.includes('Created task ') && !(line.includes('"type":"user"') && !line.includes('"tool_result"'))) continue;
        try { entries.push(JSON.parse(line)); } catch { /* a half-written last line */ }
      }
      const got = chatWords(entries, wanted);
      if (entries.some((e) => typedWords(e))) typed += 1;
      addChatWords(found, got);
    }
  }
  return { found, chats, typed };
}

/**
 * Picture one change. Returns the row it recorded (or would record, with
 * `dryRun`). Throws RunFailed when the run itself broke.
 *
 *   previous: the captured card just before it ({ page, screenshot_path }),
 *             or undefined to read it from the live table
 *   retake:   the change's own captured row, being retaken: the picture goes
 *             to a new file, and a failure records nothing, leaving that row
 *             as it was (the returned row then has `retakeFailed`)
 */
async function capture(rev, { dryRun = null, previous, retake = null } = {}) {
  const info = commitInfo(rev);
  const { noTask = null, ...words } = captureWords(ticketWords(info.ticketUrl), retake);
  const base = { sha: info.sha, mergedAt: info.mergedAt, prNumber: info.prNumber, title: info.title, ticketUrl: info.ticketUrl, ...words };
  const before = previous !== undefined ? previous : previousCard(await recorded(), info.mergedAt);
  const pattern = choosePage({ ...info, prompt: words.prompt });
  console.log(`${info.sha.slice(0, 7)} ${info.title}\n  page: ${pattern ?? 'no screen'}`);
  if (noTask) console.log(noTask);
  const finish = async (row, png) => {
    if (dryRun) {
      console.log(`  dry run, nothing stored: ${JSON.stringify(row)}`);
    } else {
      await record(row, png, { keepOld: Boolean(retake) });
      console.log(`  recorded: ${row.capture_state}${row.failure_reason ? ` — ${row.failure_reason}` : ''}`);
    }
    return row;
  };
  if (!pattern) return finish(entryRow({ ...base, state: 'no screen' }));

  const usesDb = info.files.some((f) => f.startsWith('supabase/migrations/'));
  const png = dryRun ? resolve(dryRun) : join(tmpdir(), `wavecenter-evolution-${info.sha}.png`);
  let dir = null;
  let page = pattern;
  let locked = false;
  let stopApp = null;
  try {
    dir = buildAt(info.sha);
    let local = { url: 'http://127.0.0.1:1', anon: 'none' };
    let cookies = [];
    if (usesDb) {
      const lock = takeTestDbLock();
      if (!lock.ok) throw new Busy(`another run is using the test database (lock ${TEST_DB_LOCK}). Try again when it finishes.`);
      locked = true;
      local = localStack();
      console.log(`  rebuilding the test database from this change's migrations and copying in the live rows as of ${info.mergedAt}...`);
      resetTestDb(info.sha);
      const { session, tasks } = await copyLive(local, info.mergedAt);
      page = fillPage(pattern, tasks);
      if (!page) throw new CaptureFailed(`the page ${pattern} needs a task, and no task existed yet`);
      if (existsSync(join(dir, 'node_modules/@supabase/ssr')) && page !== '/sign-in') cookies = sessionCookies(dir, local, session);
    }
    console.log(`  starting it and photographing ${page}...`);
    const app = await startApp(dir, local);
    stopApp = app.stop;
    await screenshot({ base: app.base, page, cookies, file: png });
    const hash = sha256(readFileSync(png));
    if (before && hash === await storedHash(before.screenshot_path)) {
      console.log(`  the picture is exactly the same as the card before it (${before.page}), so it is left off the scroller`);
      return await finish(entryRow({ ...base, page, state: 'no screen' }));
    }
    const path = retake ? `${info.sha}-${hash.slice(0, 12)}.png` : `${info.sha}.png`;
    return await finish(entryRow({ ...base, page, screenshotPath: path, state: 'captured' }), png);
  } catch (err) {
    if (err.dir) dir = err.dir;
    await settle(); // let a stop signal that arrived with the failure land first
    if (stopping) throw new Stopped(`stopped part-way through ${info.sha.slice(0, 7)}; nothing was recorded for it`);
    if (!(err instanceof CaptureFailed)) throw err;
    if (retake) {
      console.log(`  retake FAILED — ${err.message}. The old row and picture are left as they were.`);
      return { ...retake, retakeFailed: err.message };
    }
    return await finish(entryRow({ ...base, page, state: 'failed', reason: err.message }));
  } finally {
    if (stopApp) stopApp();
    try {
      if (locked) {
        console.log('  wiping the local copy...');
        try { wipe(); } finally { releaseTestDbLock(); }
      }
    } finally {
      dropWorktree(dir);
      if (!dryRun) rmSync(png, { force: true });
    }
  }
}

/** Tell the ticket its picture could not be taken: one plain comment, nothing else. */
function tellTicket(row) {
  const lanes = ['scripts/evolution_lane.sh', 'scripts/merge_lane.sh']
    .map((file) => sh('git', ['-C', REPO, 'show', `${row.commit_sha}^1:${file}`]))
    .map((r) => (r.ok ? r.stdout : '')).join('\n');
  if (!laneCapturedOnMerge(lanes)) return;
  const task = ticketOf(row.ticket_url);
  if (!task) {
    console.log('  no ticket link on this change, so no ticket to tell.');
    return;
  }
  const sent = noteTicket(task, failureComment(row));
  console.log(sent.ok ? `  told ticket ${task} the screenshot could not be taken.` : `  could not comment on ticket ${task}: ${tail(sent.out)}`);
}

// ------------------------------------------------- when the run itself breaks

const RUN_STATE = join(homedir(), 'loop-logs', 'wavecenter-evolution-run-failures.json');

function readRunState() {
  try { return JSON.parse(readFileSync(RUN_STATE, 'utf8')); } catch { return null; }
}

function writeRunState(state) {
  if (!state) { rmSync(RUN_STATE, { force: true }); return; }
  mkdirSync(dirname(RUN_STATE), { recursive: true });
  writeFileSync(RUN_STATE, `${JSON.stringify(state, null, 2)}\n`);
}

/**
 * One command of WaveCenter's own door (`npm run wavecenter`,
 * scripts/wavecenter_tasks.mjs, WC-287), the one its ticket writes go
 * through. This script already runs under `doppler run`, and the lane names
 * its seat in TRACKER_TOKEN_NAME, so the door signs in as that seat.
 */
function door(args, input) {
  try {
    return sh(process.execPath, [join(REPO, 'scripts/wavecenter_tasks.mjs'), ...args], { input });
  } catch (err) {
    return { ok: false, out: err.message };
  }
}

/**
 * A plain note on a tracker ticket, read back, through the door's `comment`.
 * A quoted ("> ") line in a failure reason is escaped (\>) out of a quote,
 * so the note reads the same everywhere. A ClickUp ticket from before the
 * move is history, read only (CLAUDE.md: never a ClickUp write for new
 * work), so it gets no note, and the log says so.
 */
function noteTicket(task, body) {
  const text = String(body).replace(/^(\s*)>/gm, '$1\\>');
  if (onTracker(task)) return door(['comment', '--task', task, '--body-file', '-'], text);
  return { ok: false, out: `${task} is a ClickUp ticket from before the move, and ClickUp is read only now` };
}

/**
 * File the ticket (in Building, which no loop claims, until the card moves it
 * to Needs your input) and post the card. A step that fails is said in the
 * log and left for the next pass: a ticket filed but not yet asked on is kept
 * as `pending` and asked on again, never filed twice.
 */
function tellDane(state) {
  let task = state.pending;
  if (!task) {
    const idFile = join(tmpdir(), `evolution-run-alert-${process.pid}.txt`);
    const made = door(['task', '--name', RUN_ALERT_NAME, '--status', 'building', '--body-file', '-', '--id-out', idFile], runAlertDescription(state));
    task = existsSync(idFile) ? readFileSync(idFile, 'utf8').trim() : null;
    rmSync(idFile, { force: true });
    if (!task) {
      console.error(`  could NOT file the ticket that tells Dane: ${tail(made.out)}. The next pass tries again.`);
      return state;
    }
  }
  const asked = door(['ask', '--task', task, '--status', 'Needs your input', '--body-file', '-'], runAlertCard(state));
  if (!asked.ok) {
    console.error(`  filed ticket ${task}, but could NOT post Dane's card on it: ${tail(asked.out)}. The next pass tries again.`);
    return { ...state, pending: task };
  }
  console.error(`  ${state.count} broken runs in a row: told Dane on ticket ${task} (${ticketPage(task)}).`);
  const { pending, ...rest } = state;
  return { ...rest, carded: task, tickets: [...state.tickets, task] };
}

/** Note on each card of this outage that it works again; keep any not yet noted. */
function tellRecovered(state) {
  const left = state.tickets.filter((task) => {
    const sent = noteTicket(task, recoveredNote());
    console.log(sent.ok ? `  told ticket ${task} picture-taking works again.` : `  could NOT tell ticket ${task} picture-taking works again: ${tail(sent.out)}. The next pass tries again.`);
    return !sent.ok;
  });
  return left.length ? { tickets: left } : null;
}

/** Count this `missing` pass: broken (`reason`) or clean (no reason). */
function countRun(reason) {
  const { state, action } = nextRunState(readRunState(), reason ? { reason } : { ok: true });
  let after = state;
  if (action === 'card') after = tellDane(state);
  else if (action === 'recovered') after = tellRecovered(state);
  else if (state) console.error(`  broken run ${state.count} in a row with this reason${state.carded ? `; Dane was told on ticket ${state.carded}` : ''}.`);
  writeRunState(after);
}

const tally = () => ({ retaken: 0, leftOff: 0, kept: 0, failed: 0, reasons: [] });

/**
 * Retake every captured change whose page the current rules choose
 * differently, and leave off a picture identical to the card before it.
 * Counts into `out` as it goes (so a caller still has them after a stop),
 * and returns it, with each failed retake's reason.
 *
 * `newNeighboursOnly` (the Evolution lane) compares pictures only where this run
 * made two cards neighbours: after a retake, or where a card between them
 * was left off. Two untouched neighbours were compared when the later one
 * was taken, and downloading every stored picture on every pass would grow
 * past the lane's time limit (47 seconds for 62 cards on 2026-11-01). The
 * hand-run `recapture` still compares every pair.
 */
async function recapture({ plan = false, newNeighboursOnly = false, out = tally() } = {}) {
  const hashes = new Map();
  const hashOf = async (path) => {
    if (!hashes.has(path)) hashes.set(path, await storedHash(path));
    return hashes.get(path);
  };
  let prev = null;
  let fresh = false; // prev and the next card were not neighbours before this run
  for (const row of (await recorded()).filter((r) => r.capture_state === 'captured')) {
    if (stopping) throw new Stopped(`stopped before retaking ${row.commit_sha.slice(0, 7)}`);
    const pattern = choosePage({ ...commitInfo(row.commit_sha, { ticket: false }), prompt: row.prompt });
    const label = `${row.commit_sha.slice(0, 7)} ${row.title}`;
    if (pattern && !samePage(pattern, row.page)) {
      if (plan) {
        console.log(`${label}\n  would retake: ${row.page} -> ${pattern}`);
        out.retaken += 1;
        prev = { page: pattern, screenshot_path: null };
        continue;
      }
      const got = await capture(row.commit_sha, { previous: prev, retake: row });
      if (got.retakeFailed) { out.failed += 1; out.reasons.push(`${row.commit_sha.slice(0, 7)}: ${got.retakeFailed}`); prev = row; fresh = false; }
      else if (got.capture_state === 'captured') { out.retaken += 1; prev = got; fresh = true; }
      else { out.leftOff += 1; fresh = true; }
      continue;
    }
    const same = (fresh || !newNeighboursOnly) && prev?.screenshot_path && await hashOf(prev.screenshot_path);
    if (same && same === await hashOf(row.screenshot_path)) {
      console.log(`${label}\n  ${plan ? 'would leave off' : 'leaving off'}: its picture is exactly the same as the card before it`);
      out.leftOff += 1;
      fresh = true;
      if (plan) continue;
      const saved = await live(`/rest/v1/evolution_entries?commit_sha=eq.${row.commit_sha}&capture_state=eq.captured`, {
        method: 'PATCH', body: { capture_state: 'no screen', screenshot_path: null }, headers: { Prefer: 'return=representation' },
      });
      if (saved.status >= 300 || !Array.isArray(saved.json) || saved.json[0]?.capture_state !== 'no screen') {
        throw new RunFailed(`leaving off ${row.commit_sha.slice(0, 7)} failed: HTTP ${saved.status} ${JSON.stringify(saved.json)}`);
      }
      continue;
    }
    out.kept += 1;
    prev = row;
    fresh = false;
  }
  return out;
}

function recaptureSummary({ retaken, leftOff, kept, failed }, plan = false) {
  const verb = plan ? ['would retake', 'would leave off'] : ['retook', 'left off'];
  return `recapture${plan ? ' --plan (nothing changed)' : ''}: ${verb[0]} ${retaken}, ${verb[1]} ${leftOff} identical picture(s), kept ${kept}${failed ? `; ${failed} retake(s) FAILED and kept their old row (reasons above)` : ''}.`;
}

// ------------------------------------- retaking after the rules change (lane)

const RECAPTURE_STATE = join(homedir(), 'loop-logs', 'wavecenter-evolution-recapture.json');

function readRecaptureState() {
  try { return JSON.parse(readFileSync(RECAPTURE_STATE, 'utf8')); } catch { return null; }
}

function writeRecaptureState(state) {
  mkdirSync(dirname(RECAPTURE_STATE), { recursive: true });
  writeFileSync(RECAPTURE_STATE, `${JSON.stringify(state, null, 2)}\n`);
}

/** The ticket of the latest change to the picture rules this checkout runs, or null. */
function rulesTicket() {
  const sha = git(['log', '-1', '--format=%H', 'HEAD', '--', RULES_FILE]);
  return sha ? ticketOf(commitInfo(sha).ticketUrl) : null;
}

function noteOn(task, body) {
  if (!task) return false;
  const sent = noteTicket(task, body);
  console.log(sent.ok ? `  noted it on ticket ${task}.` : `  could NOT note it on ticket ${task}: ${tail(sent.out)}.`);
  return sent.ok;
}

/**
 * The Evolution lane's step after `missing`: when the picture rules (RULES_FILE)
 * differ from the ones the last successful retake used, run `recapture`, so
 * a merged rules fix reaches the old cards without a session remembering to.
 * Unchanged rules retake nothing. The fingerprint lives on the Mini in
 * RECAPTURE_STATE, never in the repo; a failed retake keeps the old one, so
 * the next pass tries again, and the rules change's ticket hears once.
 */
async function recaptureIfRulesChanged() {
  const rules = sha256(readFileSync(join(REPO, RULES_FILE))).slice(0, 12);
  const before = readRecaptureState();
  if (!recaptureDue(before, rules)) {
    console.log(`recapture: the picture rules (${rules}) are the ones the last retake used; nothing to retake.`);
    process.exit(0);
  }
  console.log(`recapture: the picture rules changed (${before?.done ?? 'no retake recorded on this machine'} -> ${rules}); retaking the cards they choose differently...`);
  let outcome;
  let summary = '';
  const got = tally();
  try {
    await recapture({ newNeighboursOnly: true, out: got });
    summary = recaptureSummary(got);
    console.log(summary);
    outcome = got.failed ? { reason: got.reasons.join('; ') } : { ok: true };
  } catch (err) {
    if (err instanceof Stopped || stopping) {
      // Record the cut-off before exiting, so a run that never finishes is
      // counted and, once stuck, told; the time limit allows 30 seconds for it.
      console.error(`recapture STOPPED at the time limit after retaking ${got.retaken} card(s). The next pass carries on.`);
      outcome = { stopped: true, progressed: got.retaken > 0 };
    } else if (err instanceof Busy) {
      console.log(`recapture: ${err.message} Nothing changed; the next pass tries again.`);
      outcome = { busy: true };
    } else if (err instanceof RunFailed) {
      console.error(`recapture FAILED — ${err.message}`);
      outcome = { reason: err.message };
    } else throw err;
  }
  const { state, action } = nextRecaptureState(before, rules, outcome);
  if (action === 'tell') {
    const task = rulesTicket();
    if (!task) console.log('  the latest change to the picture rules has no ticket link, so no ticket to tell.');
    if (!task || noteOn(task, recaptureFailedComment(state.reason))) state.told = task ?? 'none';
  } else if (action === 'recovered' && before.told !== 'none') {
    noteOn(before.told, recaptureDoneNote(summary.replace(/^recapture: /, '').replace(/\.$/, '')));
  }
  writeRecaptureState(state);
  process.exit(outcome.stopped ? 143 : outcome.ok || outcome.busy ? 0 : 1);
}

async function recorded() {
  const got = await live('/rest/v1/evolution_entries?select=*&order=merged_at');
  if (got.status >= 300) throw new RunFailed(`could not read evolution_entries: HTTP ${got.status} ${JSON.stringify(got.json)}`);
  return got.json;
}

// ---------------------------------------------------------------- commands

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === 'capture' && rest[0]) {
    const dryAt = rest.indexOf('--dry-run');
    const dryRun = dryAt >= 0 ? rest[dryAt + 1] : null;
    if (dryAt >= 0 && !dryRun) throw new RunFailed('--dry-run needs a file to write the screenshot to.');
    requireLive();
    const row = await capture(rest[0], { dryRun });
    process.exit(row.capture_state === 'failed' ? 1 : 0);
  } else if (command === 'backfill') {
    requireLive();
    git(['fetch', '--quiet', 'origin', 'main']);
    const done = new Set((await recorded()).filter((r) => r.capture_state === 'captured').map((r) => r.commit_sha));
    const shas = git(['rev-list', '--first-parent', '--reverse', 'origin/main']).split('\n').filter(Boolean);
    let failed = 0;
    for (const sha of shas) {
      if (done.has(sha)) continue;
      const row = await capture(sha);
      if (row.capture_state === 'failed') failed += 1;
    }
    console.log(`backfill: ${shas.length} change(s) on main; ${failed} failed (each with its reason above).`);
    process.exit(0);
  } else if (command === 'missing') {
    requireLive();
    git(['fetch', '--quiet', 'origin', 'main']);
    const shas = git(['rev-list', '--first-parent', '--reverse', 'origin/main']).split('\n').filter(Boolean);
    const todo = missingShas(shas, await recorded());
    let failed = 0;
    for (const sha of todo) {
      if (stopping) throw new Stopped(`stopped before ${sha.slice(0, 7)}`);
      const row = await capture(sha);
      if (row.capture_state === 'failed') {
        failed += 1;
        tellTicket(row);
      }
    }
    console.log(todo.length
      ? `missing: captured ${todo.length} change(s) that had no row; ${failed} failed (each with its reason above).`
      : `missing: all ${shas.length} change(s) on main already have a row; nothing to capture.`);
    countRun(null);
    process.exit(0);
  } else if (command === 'words') {
    const plan = rest.includes('--plan');
    requireLive();
    const todo = (await recorded()).filter((r) => r.prompt == null);
    const words = new Map();
    let unread = 0;
    for (const r of todo) {
      const got = ticketWords(r.ticket_url);
      if (!got) unread += 1;
      else words.set(r.commit_sha, got.prompt ? { prompt: got.prompt, threadUrl: got.threadUrl, from: 'its ticket' } : null);
    }
    // A ticket with none of his words: the chat that made it, if it was made on this machine.
    const ask = new Set(todo.filter((r) => words.get(r.commit_sha) === null && ticketOf(r.ticket_url)).map((r) => ticketOf(r.ticket_url)));
    const chats = ask.size ? await chatTicketWords(ask) : null;
    if (chats) console.log(`read ${chats.chats} Claude Code chat(s) in ${CHATS}, ${chats.typed} of them with anything typed by a person, for the ${ask.size} ticket(s) with none of Dane's words on them.`);
    let filled = 0, none = 0;
    for (const r of todo) {
      if (!words.has(r.commit_sha)) continue;
      const said = chats?.found.get(ticketOf(r.ticket_url));
      const w = words.get(r.commit_sha) ?? (said ? { prompt: said, threadUrl: r.ticket_url, from: 'the Claude Code chat that made its ticket' } : null);
      if (!w) {
        none += 1;
        const where = !r.ticket_url ? 'it names no ticket'
          : chats?.found.has(ticketOf(r.ticket_url)) ? 'not on its ticket, and a loop made the ticket, so nobody typed them'
          : 'not on its ticket, and no chat on this machine made the ticket';
        console.log(`${r.commit_sha.slice(0, 7)} ${r.title}\n  no words of Dane's on record: ${where}. The card keeps its short statement.`);
        continue;
      }
      if (plan) {
        filled += 1;
        console.log(`${r.commit_sha.slice(0, 7)} ${r.title}\n  would fill his words: ${w.prompt.split('\n')[0]}\n  from: ${w.from}`);
        continue;
      }
      const saved = await live(`/rest/v1/evolution_entries?commit_sha=eq.${r.commit_sha}&prompt=is.null`, {
        method: 'PATCH', body: { prompt: w.prompt, thread_url: w.threadUrl }, headers: { Prefer: 'return=representation' },
      });
      if (saved.status >= 300 || !Array.isArray(saved.json) || saved.json[0]?.prompt !== w.prompt) {
        throw new RunFailed(`saving Dane's words for ${r.commit_sha.slice(0, 7)} "${r.title}" failed, so that card still has none (and the cards after it were not tried): HTTP ${saved.status} ${JSON.stringify(saved.json)}`);
      }
      filled += 1;
      console.log(`${r.commit_sha.slice(0, 7)} ${r.title}\n  his words: ${w.prompt.split('\n')[0]}\n  from: ${w.from}`);
    }
    console.log(`words${plan ? ' (plan, nothing saved)' : ''}: ${todo.length} change(s) had none; ${plan ? 'would fill' : 'filled'} ${filled}, ${none} with none of Dane's words on record, ${unread} whose ticket could not be read.`);
    process.exit(unread ? 1 : 0);
  } else if (command === 'recapture' && rest.includes('--if-rules-changed')) {
    requireLive();
    await recaptureIfRulesChanged();
  } else if (command === 'recapture') {
    const plan = rest.includes('--plan');
    requireLive();
    const got = await recapture({ plan });
    console.log(recaptureSummary(got, plan));
    process.exit(got.failed ? 1 : 0);
  } else if (command === 'list') {
    requireLive();
    const rows = await recorded();
    for (const row of rows) console.log(listLine(row));
    console.log(rows.length ? `${rows.length} change(s) recorded.` : 'No changes recorded yet: run `npm run evolution -- backfill`.');
    process.exit(0);
  } else {
    console.error('usage: npm run evolution -- capture <sha> [--dry-run <file.png>] | backfill | missing | words [--plan] | recapture [--plan | --if-rules-changed] | list');
    process.exit(1);
  }
} catch (err) {
  if (err instanceof Stopped || stopping) {
    console.error(`evolution STOPPED at the time limit — ${err instanceof Stopped ? err.message : `part-way through, and then: ${err.message}`}. The next pass picks it up again.`);
    process.exit(143);
  }
  if (!(err instanceof RunFailed)) throw err;
  console.error(`evolution FAILED — ${err.message}`);
  // Another run holding the test database is a short clash, not a breakage: leave the count alone.
  if (command === 'missing' && !(err instanceof Busy)) countRun(err.message);
  process.exit(1);
}
