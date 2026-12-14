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
 *       read-only (WC-279), printing the lines the old door's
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
 *       with the lines and exit codes of the old door's `task`;
 *       see file.mjs.
 *   status --task WC-<n> --status S [--if-status S]
 *   ask --task WC-<n> [--status S] --body-file <f|-> [--no-move]
 *       moving a ticket and handing it to Dane (WC-283): `status` refuses
 *       Dane's two statuses and clears the assignee; `ask` checks his card,
 *       posts it, moves the ticket into his status and assigns him; both
 *       read back. Exit 3: --if-status did not match. See move.mjs.
 *   pr-opened --task WC-<n> --pr <url|number> [--repo owner/name] [--if-missing] [--human-hours <N>] [--body-file <f|->]
 *   verdict --task WC-<n> --pass|--fail --if-status "In review" [--commit <40-hex>] [--body-file <f|->] [--no-guard] [--fourth-round-anyway]
 *       recording a pull request and a review verdict (WC-284), each read
 *       back, with the lines and exit codes of today's commands of the same
 *       names (pr-opened: 4 the PR body has no link to the ticket; verdict:
 *       3 the ticket moved, or a fourth send-back). See record.mjs.
 *   claim --task WC-<n>
 *   pass-reconcile
 *       the build lane's claim and its hand-back of a ticket a dead pass left
 *       in Building (WC-285), with the claim marker today's door keeps, and
 *       its lines and exit codes (claim: 3 not claimable or moved; reconcile:
 *       3 handed one back, 2 could not tell). See claim.mjs.
 *   settings | wip-check
 *   pause-check --lane <lane>
 *   pass-timeout --pass <skill> [--limit <seconds>] [--snapshot <file>]
 *       what the lane runners ask before and after a pass (WC-286): the
 *       Settings page as name=value lines, may this lane start (0 run, 3
 *       paused; it fails safe), is there room under the work-in-progress cap
 *       (0 room, 3 full, 1 could not tell; it fails open), and a note on the
 *       ticket a pass held when the time limit stopped it. See lanes.mjs.
 *   main-moved --merged <PR number> [--dry-run]
 *       after a merge, one `MAIN MOVED:` note on every Building, In review
 *       and Rework ticket whose PR is still open: no-overlap, same-files,
 *       conflict or cannot-tell, each read back (WC-292). The relay runs it
 *       after each merge it makes. Exit 1 when a ticket was not told. See
 *       mainMoved.mjs.
 *   relay [--dry-run]
 *       WaveCenter's own merge lane (WC-290, WC-291, WC-293): one line per
 *       Ready to launch and Needs your input ticket saying what it did (or,
 *       with --dry-run, would do) and why. For real it runs the pre-merge
 *       step, squash-merges on Dane's word, moves the ticket on and marks How
 *       It Ended done; closes a ticket on his close word once its work is
 *       merged; and moves a Needs your input ticket on his answer to its
 *       question card. Every write is read back. Exit 1 when something could
 *       not be read or a write did not stick. See relay.mjs, handBack.mjs.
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
import { MOVE_COMMANDS, MOVE_USAGE, danesStatusRefusal, readStatus, runAsk, runStatus } from './move.mjs';
import { RECORD_COMMANDS, RECORD_USAGE, readHumanHours, readPr, readReviewedCommit, runPrOpened, runVerdict } from './record.mjs';
import { CLAIM_COMMANDS, CLAIM_USAGE, gitCommonDir, lockDirFor, markerFileIn, readLock, runClaim, runPassReconcile } from './claim.mjs';
import { LANE_COMMANDS, LANE_NAME, LANE_USAGE, pauseVerdict, runPassTimeout, runPauseCheck, runSettings, runWipCheck, unknownWip } from './lanes.mjs';
import { RELAY_COMMANDS, RELAY_USAGE, runGh, runRelay } from './relay.mjs';
import { MAIN_MOVED_COMMANDS, MAIN_MOVED_USAGE, runGit, runMainMoved } from './mainMoved.mjs';
import { DOCTOR_COMMANDS, DOCTOR_USAGE, runRepoCheck } from './doctor.mjs';
import { NEEDS_YOUR_INPUT, isDanes } from './statuses.mjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const DOOR_COMMANDS = Object.freeze(['ticket-type', 'set-type', 'type-backfill', ...READ_COMMANDS, ...QUEUE_COMMANDS, ...WRITE_COMMANDS, ...FILE_COMMANDS, ...MOVE_COMMANDS, ...RECORD_COMMANDS, ...CLAIM_COMMANDS, ...LANE_COMMANDS, ...MAIN_MOVED_COMMANDS, ...DOCTOR_COMMANDS, ...RELAY_COMMANDS]);

export const DOOR_USAGE = `  ticket-type --ticket WC-<n>
  set-type --ticket WC-<n> [--type <v>] [--started-by <v>] [--ended <v>]
  type-backfill [--apply]
${READ_USAGE}
${QUEUE_USAGE}
${WRITE_USAGE}
${FILE_USAGE}
${MOVE_USAGE}
${RECORD_USAGE}
${CLAIM_USAGE}
${LANE_USAGE}
${MAIN_MOVED_USAGE}
${DOCTOR_USAGE}
${RELAY_USAGE}`;

/**
 * WaveCenter's own merge lane (WC-290). Since WC-294 the relay schedule
 * (`scripts/run_relay.sh`) runs it, so it is on DOOR_COMMANDS and
 * check:door-names fails on a skill or doc line that still sends `relay`
 * through the old door. Exported on its own too, for wavecenter_tasks.mjs.
 */
export { RELAY_COMMANDS };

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
 * `config`, `env`, `fetchImpl` and `cwd` are for the tests, and so are
 * `markerFile` (the claim marker), `lock` (the build lane's lock, as
 * claim.mjs's readLock answers) and `worktrees`.
 */
export async function runDoorCommand(argv, { env = process.env, out = console.log, err = console.error, config, fetchImpl, table, cwd, prState, prView, stdin, writeFile, markerFile, lock, worktrees, openPrs, readFile, nowMs, gh, runStep, nowIso, git } = {}) {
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

  // The claim marker (claim.mjs): beside the checkout's shared git folder,
  // where today's door keeps it. Only `claim`, `pass-reconcile`, `status`
  // and `ask` touch it.
  const markerAt = () => ({ file: markerFile ?? markerFileIn(gitCommonDir(cwd ?? process.cwd())) });

  if (DOCTOR_COMMANDS.includes(cmd)) {
    // `repo-check` (WC-295), read-only, asked by `npm run doctor`.
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    return runRepoCheck({ tracker, door, out, err });
  }

  if (LANE_COMMANDS.includes(cmd)) {
    // The same options as the old door's `<command>`; pass-timeout is new.
    let lane;
    let pass;
    let limit;
    let snapshotFile;
    if (cmd === 'pause-check') {
      lane = option(argv, 'lane');
      if (typeof lane !== 'string' || !LANE_NAME.test(lane)) {
        err(`pause-check: refused — --lane names the lane asking, e.g. loop-build or relay; got ${lane === undefined || lane === true ? 'none' : `"${lane}"`}.`);
        return 2;
      }
    }
    if (cmd === 'pass-timeout') {
      pass = option(argv, 'pass');
      if (typeof pass !== 'string' || !LANE_NAME.test(pass)) return usage('name the pass that was stopped with --pass <skill>, e.g. --pass loop-build.');
      limit = option(argv, 'limit');
      if (limit === true) return usage('--limit needs the time limit in seconds.');
      snapshotFile = option(argv, 'snapshot');
      if (snapshotFile === true) return usage('--snapshot needs the snapshot file.');
      if (snapshotFile !== undefined) snapshotFile = resolve(cwd ?? process.cwd(), snapshotFile);
    }
    if (!door.project && cmd !== 'pass-timeout') {
      // Each command fails its own way, on its one line: pause-check pauses,
      // wip-check could not tell, settings prints nothing and exits 1.
      const why = 'spirality.project.json names no projectSlug, so the Settings page cannot be read';
      if (cmd === 'pause-check') { const v = pauseVerdict({ ok: false, why }, lane); out(v.line); return v.code; }
      if (cmd === 'wip-check') { const v = unknownWip(why); out(v.line); return v.code; }
      err(`${cmd}: ${why}.`);
      return 1;
    }
    // A sign-in that fails is answered the way each command fails: pause-check
    // pauses, wip-check could not tell, settings and pass-timeout exit 1.
    let tracker = null;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      if (cmd === 'settings') return 1;
    }
    if (cmd === 'settings') return runSettings({ tracker, door, out, err });
    if (cmd === 'pause-check') return runPauseCheck({ lane, tracker, door, out });
    if (cmd === 'wip-check') return runWipCheck({ tracker, door, env, out, err, ...(openPrs ? { openPrs } : {}), ...(nowMs ? { nowMs } : {}) });
    return runPassTimeout({ pass, limit, snapshotFile, passMarker: markerAt(), tracker, out, err, ...(readFile ? { readFile } : {}) });
  }

  if (CLAIM_COMMANDS.includes(cmd)) {
    // The same options as the old door's `claim` and `pass-reconcile`.
    let id;
    if (cmd === 'claim') {
      const taskArg = option(argv, 'task');
      if (taskArg === undefined || taskArg === true) return usage('name the ticket with --task WC-<n>.');
      const read = readTicketId(taskArg, door.prefix);
      if (read.problem) return usage(read.problem);
      id = read.id;
    }
    if (!door.project) { err(`${cmd}: spirality.project.json names no projectSlug, so the build lane's lock cannot be found.`); return 1; }
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    const laneLock = lock ?? readLock(lockDirFor({ logDir: door.logDir, project: door.project }), { runnerPid: env.LOOP_RUNNER_PID });
    const passMarker = markerAt();
    if (cmd === 'claim') return runClaim({ id, tracker, passMarker, lock: laneLock, out, err });
    return runPassReconcile({ tracker, passMarker, lock: laneLock, out, err, ...(worktrees ? { worktrees } : {}) });
  }

  if (RELAY_COMMANDS.includes(cmd)) {
    // A dry run writes nothing (WC-290); without it the lane merges on
    // Dane's word (WC-291). The relay schedule runs it since WC-294.
    // Anything but `--dry-run` is refused before the tracker is touched: a
    // mistyped `--dryrun` must never run a real pass that merges.
    const extra = argv.slice(1).filter((a) => a !== '--dry-run');
    if (extra.length) return usage(`${JSON.stringify(extra[0])} is not an option of relay; the only one is --dry-run (nothing was read or written).`);
    const dryRun = argv.includes('--dry-run');
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    const code = await runRelay({ dryRun, tracker, door, out, err, ...(gh ? { gh } : {}), ...(git ? { git } : {}), ...(runStep ? { runStep } : {}), ...(nowIso ? { now: nowIso } : {}) });
    // The last line of the old relay's pass, kept so the log reads the same (WC-294).
    const requests = tracker.requestCount?.() ?? 0;
    if (requests) err(`  tracker: ${requests} request(s) this run`);
    return code;
  }

  if (MAIN_MOVED_COMMANDS.includes(cmd)) {
    // The relay runs this step after every merge it makes; a session that
    // merged by hand runs it with the PR it merged (WC-292). `--pr` is the
    // old door's name for the same number.
    const extra = argv.slice(1).filter((a, i, all) => a !== '--dry-run' && !['--merged', '--pr'].includes(a) && !['--merged', '--pr'].includes(all[i - 1]));
    if (extra.length) return usage(`${JSON.stringify(extra[0])} is not an option of main-moved (nothing was read or written).`);
    const given = option(argv, 'merged') ?? option(argv, 'pr');
    const mergedNumber = Number(String(given === true || given === undefined ? '' : given).replace(/^#/, ''));
    if (!Number.isInteger(mergedNumber) || mergedNumber <= 0) return usage('--merged needs the number of the pull request that merged, like --merged 265.');
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    return runMainMoved({ mergedNumber, dryRun: argv.includes('--dry-run'), tracker, door, out, err, gh: gh ?? runGh, git: git ?? runGit });
  }

  if (QUEUE_COMMANDS.includes(cmd)) {
    // The same options as the old door's `queue` and `waiting`.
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
    // The same options as the old door's `task`, less --list:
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

  if (RECORD_COMMANDS.includes(cmd)) {
    // The same options as the old door's `pr-opened` and
    // `verdict`. Everything is checked, and the body read, before the
    // tracker or GitHub is asked anything.
    const taskArg = option(argv, 'task');
    if (taskArg === undefined || taskArg === true) return usage('name the ticket with --task WC-<n>.');
    const read = readTicketId(taskArg, door.prefix);
    if (read.problem) return usage(read.problem);
    let pr;
    let humanHours = null;
    let passed;
    let ifStatus = null;
    let commit = null;
    if (cmd === 'pr-opened') {
      const prArg = option(argv, 'pr');
      if (prArg === undefined || prArg === true) return usage('name the pull request with --pr <url|number>.');
      if (argv.includes('--human-hours')) {
        const raw = option(argv, 'human-hours');
        const h = readHumanHours(raw === true ? '' : raw);
        if (h.problem) { err(`--human-hours: ${h.problem}. Nothing was written.`); return 2; }
        humanHours = h.hours;
      }
      const repo = option(argv, 'repo');
      if (repo === true) return usage('--repo needs owner/name.');
      pr = readPr(prArg, repo ?? door.githubRepo);
      if (pr.problem) { err(pr.problem); return 2; }
    } else {
      const pass = argv.includes('--pass');
      const fail = argv.includes('--fail');
      if (pass === fail) { err('verdict needs --task <id> and exactly one of --pass or --fail.'); return 2; }
      passed = pass;
      const raw = option(argv, 'if-status');
      if (raw === true) return usage('--if-status needs the status you claimed, normally "In review".');
      if (raw === undefined && !argv.includes('--no-guard')) {
        err('');
        err('verdict needs --if-status "<the status you claimed>" — normally --if-status "In review".');
        err('It refuses to write if the ticket moved while you were reviewing. Pass --no-guard only as a written claim.');
        err('');
        return 2;
      }
      if (raw !== undefined) {
        const s = readStatus(raw);
        if (s.problem) { err(`${cmd}: --if-status ${s.problem} Nothing was written.`); return 2; }
        ifStatus = s.status;
      }
      if (argv.includes('--commit')) {
        const rawCommit = option(argv, 'commit');
        const c = readReviewedCommit(rawCommit === true ? '' : rawCommit);
        if (c.problem) { err(`--commit: ${c.problem}. Nothing was written.`); return 2; }
        commit = c.commit;
      }
    }
    let body = '';
    const file = option(argv, 'body-file');
    if (file === true) return usage('--body-file needs a file, or - to read standard input.');
    if (file !== undefined) {
      try {
        body = file === '-'
          ? (stdin !== undefined ? String(stdin) : readFileSync(0, 'utf8'))
          : readFileSync(resolve(cwd ?? process.cwd(), file), 'utf8');
      } catch (e) {
        err(`${cmd}: could not read ${file === '-' ? 'standard input' : file} (${e.code || e.message}). Nothing was written.`);
        return 2;
      }
    }
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    if (cmd === 'pr-opened') {
      return runPrOpened({ id: read.id, pr, humanHours, ifMissing: argv.includes('--if-missing'), extra: body, tracker, door, out, err, ...(prView ? { prView } : {}) });
    }
    return runVerdict({ id: read.id, passed, ifStatus, note: body, commit, fourthRoundAnyway: argv.includes('--fourth-round-anyway'), tracker, out, err, ...(prView ? { prView } : {}) });
  }

  if (MOVE_COMMANDS.includes(cmd)) {
    // The same options as the old door's `status` and `ask`.
    // Everything is checked, the card read and checked too, before the
    // tracker is asked anything.
    const taskArg = option(argv, 'task');
    if (taskArg === undefined || taskArg === true) return usage('name the ticket with --task WC-<n>.');
    const read = readTicketId(taskArg, door.prefix);
    if (read.problem) return usage(read.problem);
    const statusArg = option(argv, 'status');
    if (statusArg === true) return usage('--status needs a status, like --status "In review".');
    if (cmd === 'status' && statusArg === undefined) return usage('give the status to move to with --status S.');
    let status = NEEDS_YOUR_INPUT;
    if (statusArg !== undefined) {
      const s = readStatus(statusArg);
      if (s.problem) { err(`${cmd}: ${s.problem} Nothing was written.`); return 2; }
      status = s.status;
    }
    let ifStatus;
    if (cmd === 'status') {
      if (isDanes(status)) { for (const line of danesStatusRefusal(read.id, status)) err(line); return 2; }
      const raw = option(argv, 'if-status');
      if (raw === true) return usage('--if-status needs the status the ticket must still be in.');
      if (raw !== undefined) {
        const s = readStatus(raw);
        if (s.problem) { err(`${cmd}: --if-status ${s.problem} Nothing was written.`); return 2; }
        ifStatus = s.status;
      }
    }
    let body;
    if (cmd === 'ask') {
      const file = option(argv, 'body-file');
      if (file === undefined || file === true) return usage('give the card with --body-file <file>, or --body-file - to read it from standard input.');
      try {
        body = file === '-'
          ? (stdin !== undefined ? String(stdin) : readFileSync(0, 'utf8'))
          : readFileSync(resolve(cwd ?? process.cwd(), file), 'utf8');
      } catch (e) {
        err(`${cmd}: could not read ${file === '-' ? 'standard input' : file} (${e.code || e.message}). Nothing was posted and no status was moved.`);
        return 2;
      }
    }
    let tracker;
    try {
      tracker = createTracker({ baseUrl: door.apiUrl, token: env[tokenSecretName(env)], timeoutMs: env.TRACKER_HTTP_TIMEOUT_MS, fetchImpl });
    } catch (e) {
      err(`${cmd}: could not sign in to the tracker: ${e.message}`);
      return 1;
    }
    const passMarker = markerAt();
    if (cmd === 'status') return runStatus({ id: read.id, status, ifStatus, tracker, passMarker, out, err });
    const flags = { operatorAsked: argv.includes('--operator-asked'), afterHisAnswer: argv.includes('--after-his-answer'), askAgain: argv.includes('--ask-again') };
    return runAsk({ id: read.id, status, noMove: argv.includes('--no-move'), body, flags, tracker, door, passMarker, out, err });
  }

  if (WRITE_COMMANDS.includes(cmd)) {
    // The same options as the old door's `<command>`. Everything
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
    // The same option as the old door's `<command>`: --task.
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
