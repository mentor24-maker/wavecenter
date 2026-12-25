#!/usr/bin/env node
/**
 * claudeAccounts.mjs — which stored Claude account a lane pass signs in to
 * (WC-374). The lanes' runners call this; it never sees a token.
 *
 * Accounts come from the secret NAMES in Doppler wavecenter/dev: every
 * `CLAUDE_CODE_OAUTH_TOKEN_<ACCOUNT>` is one account. `CLAUDE_ACCOUNT` (a
 * name, read by the runner) says which goes first; the rest follow by name.
 *
 * One shared record, `<slug>-claude-accounts-out` in the log folder, lists the
 * accounts known to be at or over the cutoff and when each resets
 * (`<ACCOUNT> <reset epoch seconds>` per line: names and times only, never a
 * token). Every lane reads it, so none re-checks an account already out. It is
 * always written whole (temp file, then rename). An entry whose reset has
 * passed is dropped on the next read, so that account is tried in its place
 * in the order again.
 *
 * A model's own limit ("You've hit your Fable limit", WC-377) is its own entry,
 * `<ACCOUNT> <model> <reset epoch>`: that account is held back for passes on that
 * model only. Weekly, session, 5-hour and unnamed limits stay whole-account entries.
 *
 *   node claudeAccounts.mjs plan  --record <file> [--first <account>] [--cutoff <n>] [--model <family>] [--now <epoch>]   (names on stdin, one per line)
 *     → none                          no account stored: the caller keeps today's behaviour
 *     → try A B C                     the accounts not marked out, in order
 *     → sleep <seconds> <sentence>    every account is out
 *   node claudeAccounts.mjs earliest --record <file> [--first <account>] [--model <family>]   (names on stdin): the account out as a whole, and not out for the model, whose reset is earliest
 *   node claudeAccounts.mjs model-family --model <id|default> [--project <dir>] [--home <dir>]   → `<family|unknown> set|default`
 *   node claudeAccounts.mjs limit-info [--now <epoch>]   (a pass's last lines on stdin) → `<account|family> <epoch|reset|unknown>`, or nothing
 *   node claudeAccounts.mjs unmark --record <file> --account <A>   (drops its entry: its limit was found lifted)
 *   node claudeAccounts.mjs mark  --record <file> --account <A> --until <epoch> [--model <family>]
 *   node claudeAccounts.mjs mountain-time --at <epoch> [--now <epoch>]   (prints the time in Mountain time)
 *   node claudeAccounts.mjs limit-reset [--now <epoch>]   (a pass's last lines on stdin)
 *     → <epoch> when Claude's own limit message carries the reset; `reset` when it names a
 *       time that has only just passed (the limit is already lifted: mark nothing); `unknown`
 *       when it is a limit message with no readable reset; else nothing. A model's own
 *       limit prints nothing here (see limit-info), so a lane not yet restarted does
 *       not mark the whole account out for it.
 *
 * Written for WaveCenter; Spirality's code is not imported or copied.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mountainTime } from './usageCheck.mjs';
import { MODELS } from './laneModels.mjs';

export const TOKEN_PREFIX = 'CLAUDE_CODE_OAUTH_TOKEN_';
/** An account name is the secret name's suffix: letters, digits, underscores. */
const ACCOUNT_RE = /^[A-Za-z0-9][A-Za-z0-9_]*$/;
/** A pass Claude's own limit closed, with no reset time in its words, marks the account out this long. */
export const LIMIT_FALLBACK_SECONDS = 3600;

/** The model families a limit can name, from the Settings list: opus, sonnet, haiku, fable. */
export const FAMILIES = Object.freeze([...new Set(MODELS.map((m) => m.id.split('-')[1]))]);
/** What a pass is called when its model cannot be told. */
export const UNKNOWN_MODEL = 'unknown';
const RECORD_MODELS = [...FAMILIES, UNKNOWN_MODEL];

/** The family a model id or name belongs to (`claude-opus-5-6[1m]` → opus), or null. */
export function modelFamily(value) {
  const m = new RegExp(`(${FAMILIES.join('|')})`, 'i').exec(String(value ?? ''));
  return m ? m[1].toLowerCase() : null;
}

/**
 * The family Claude Code would use with no --model: the `model` value in the
 * project's .claude/settings.local.json, .claude/settings.json, then the user's
 * ~/.claude/settings.json (first one that names a model). A model with no known
 * family, or none readable, is `unknown`.
 */
export function defaultModelFamily({ projectDir = '', home = homedir() } = {}) {
  const files = [
    ...(projectDir ? [join(projectDir, '.claude', 'settings.local.json'), join(projectDir, '.claude', 'settings.json')] : []),
    ...(home ? [join(home, '.claude', 'settings.json')] : []),
  ];
  for (const f of files) {
    let model;
    try { model = JSON.parse(readFileSync(f, 'utf8'))?.model; } catch { continue; }
    if (typeof model === 'string' && model.trim()) return modelFamily(model) ?? UNKNOWN_MODEL;
  }
  return UNKNOWN_MODEL;
}

/** The accounts named by the secret names, in order: `first` (any case) first, the rest by name. */
export function accountsFrom(secretNames, first = '') {
  const found = new Set();
  for (const raw of secretNames) {
    const name = String(raw ?? '').trim();
    if (!name.startsWith(TOKEN_PREFIX)) continue;
    const account = name.slice(TOKEN_PREFIX.length);
    if (ACCOUNT_RE.test(account)) found.add(account);
  }
  const wanted = String(first ?? '').trim().toUpperCase();
  return [...found].sort().sort((a, b) => Number(b.toUpperCase() === wanted) - Number(a.toUpperCase() === wanted));
}

/**
 * The record's text → `{ ACCOUNT: resetEpoch, 'ACCOUNT:model': resetEpoch }`
 * (the first is out as a whole, the second for one model), expired entries
 * dropped, unreadable lines skipped.
 */
export function parseRecord(text, nowSeconds) {
  const out = {};
  for (const line of String(text ?? '').split('\n')) {
    const m = line.trim().match(/^(\S+)(?:\s+([a-z]+))?\s+(\d{9,12})$/);
    if (!m || !ACCOUNT_RE.test(m[1])) continue;
    if (m[2] && !RECORD_MODELS.includes(m[2])) continue;
    const key = m[2] ? `${m[1]}:${m[2]}` : m[1];
    const until = Number(m[3]);
    if (until > nowSeconds) out[key] = Math.max(out[key] ?? 0, until);
  }
  return out;
}

export function recordText(out) {
  return Object.keys(out).sort().map((k) => `${k.replace(':', ' ')} ${out[k]}\n`).join('');
}

export function readRecord(file, nowSeconds) {
  try { return parseRecord(readFileSync(file, 'utf8'), nowSeconds); } catch { return {}; }
}

/** Writes the whole record: a temp file in the same folder, then a rename. */
export function writeRecord(file, out) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp${process.pid}`;
  writeFileSync(tmp, recordText(out));
  renameSync(tmp, file);
}

/** Marks an account out until a reset: as a whole, or (with `model`) for that model only. */
export function markOut(file, account, until, nowSeconds, model = '') {
  const out = readRecord(file, nowSeconds);
  const key = model ? `${account}:${model}` : account;
  out[key] = Math.max(out[key] ?? 0, until);
  writeRecord(file, out);
}

/** Drops one account's whole-account entry (its limit was found to be lifted), writing the record whole. */
export function unmarkOut(file, account, nowSeconds) {
  const out = readRecord(file, nowSeconds);
  delete out[account];
  writeRecord(file, out);
}

/**
 * `{ line, earliest }` for the runner: `none`, `try A B`, or `sleep <seconds> <sentence>`.
 * `model` (a family, or `unknown`) is the pass's model: an account out for that model is
 * held back as well as one out as a whole. `earliest` is the account to ask the usage
 * check about again: out as a whole, not out for the model, resetting soonest.
 */
export function plan({ names, first = '', record = {}, nowSeconds, cutoff = null, model = '' }) {
  const accounts = accountsFrom(names, first);
  if (!accounts.length) return { line: 'none' };
  const whole = (a) => (record[a] > nowSeconds ? record[a] : 0);
  const forModel = (a) => (model && record[`${a}:${model}`] > nowSeconds ? record[`${a}:${model}`] : 0);
  const free = accounts.filter((a) => !whole(a) && !forModel(a));
  if (free.length) return { line: `try ${free.join(' ')}` };
  const back = Math.min(...accounts.map((a) => Math.max(whole(a), forModel(a))));
  const rechecks = accounts.filter((a) => whole(a) && !forModel(a));
  const earliestAccount = rechecks.sort((a, b) => whole(a) - whole(b))[0];
  const seconds = Math.max(1, Math.ceil(back - nowSeconds));
  const when = mountainTime(back, nowSeconds);
  const why = model && accounts.some(forModel)
    ? `no Claude account is free for ${model[0].toUpperCase()}${model.slice(1)} (out for the model, or at or over the ${cutoff ? `${cutoff}% ` : ''}cutoff); sleeping until ${when}`
    : `every Claude account is at or over the ${cutoff ? `${cutoff}% ` : ''}cutoff; sleeping until ${when}`;
  return { earliest: earliestAccount, line: `sleep ${seconds} ${why}` };
}

/**
 * A line that is Claude's own limit message: it STARTS with Claude's wording
 * ("You've hit your weekly limit · resets 5pm (America/Denver)", "You've hit
 * your session limit ...", "Claude AI usage limit reached|<epoch>"). A line that
 * merely quotes one (a pass's report) does not count.
 */
export function isLimitLine(line) {
  return /^\s*(?:you(?:['\u2019]ve| have) hit your (?:[\w.-]+ ){0,2}limit\b|(?:claude ai )?usage limit reached\b)/i.test(String(line ?? ''));
}

/**
 * Whose limit a limit line is: a model family when it names one ("You've hit your
 * Fable limit"), else `account` (weekly, session, 5-hour, plain "your limit",
 * "usage limit reached", or any word that is not a known model).
 */
export function limitScope(line) {
  const m = /^\s*you(?:['\u2019]ve| have) hit your ((?:[\w.-]+ ){0,2})limit\b/i.exec(String(line ?? ''));
  const first = m?.[1].trim().split(' ')[0]?.toLowerCase();
  return first && FAMILIES.includes(first) ? first : 'account';
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The wall clock in a time zone at an instant, as {y,mo,d,h,mi}. */
function wallClock(epochSeconds, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  }).formatToParts(new Date(epochSeconds * 1000));
  const g = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: g('year'), mo: g('month'), d: g('day'), h: g('hour'), mi: g('minute') };
}

/** The instant a wall clock reads y-mo-d h:mi in a time zone (two passes settle the offset). */
function epochFromWall(y, mo, d, h, mi, timeZone) {
  const asUtc = Date.UTC(y, mo - 1, d, h, mi) / 1000;
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const w = wallClock(guess, timeZone);
    guess += asUtc - Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) / 1000;
  }
  return guess;
}

/**
 * The reset epoch in Claude's own limit message, or null: `limit reached|<epoch>`,
 * or "resets 5pm (America/Denver)", "resets 11:20pm (...)", "resets Nov 8 at 5pm (...)".
 */
export function limitResetFrom(text, nowSeconds) {
  const r = parseLimitReset(text, nowSeconds);
  return typeof r === 'number' ? r : null;
}

/** A time-only reset that passed less than this long ago means the limit has already lifted. */
const JUST_PASSED_SECONDS = 3600;

/** Like limitResetFrom, but returns 'passed' when the named reset has only just gone by. Whole-account limits only. */
export function parseLimitReset(text, nowSeconds) {
  return parseResets(text, nowSeconds, (line) => limitScope(line) === 'account').at;
}

/**
 * The first readable reset among the limit lines `wanted` accepts: `{ at }`
 * (an epoch, 'passed', or null) and `scope` of the line it came from.
 */
function parseResets(text, nowSeconds, wanted) {
  const lines = String(text ?? '').split('\n');
  for (const line of lines) {
    if (!isLimitLine(line) || !wanted(line)) continue;
    const at = resetOfLine(line, nowSeconds);
    if (at != null) return { at, scope: limitScope(line) };
  }
  return { at: null, scope: null };
}

/** One limit line's reset: an epoch, 'passed', or null. */
function resetOfLine(line, nowSeconds) {
  {
    const e = /limit reached\|(\d{10})\b/i.exec(line);
    if (e) {
      const at = Number(e[1]);
      if (at > nowSeconds && at - nowSeconds < 8 * 86400) return at;
      if (at <= nowSeconds && nowSeconds - at < JUST_PASSED_SECONDS) return 'passed';
      return null;
    }
    const m = /resets (?:([a-z]{3})[a-z]* (\d{1,2}) at )?(\d{1,2})(?::(\d{2}))?\s*([ap])m\s*\(([^)]+)\)/i.exec(line);
    if (!m) return null;
    const [, mon, day, hr, min, ap, zone] = m;
    let h = Number(hr) % 12 + (ap.toLowerCase() === 'p' ? 12 : 0);
    const mi = Number(min ?? 0);
    try {
      const today = wallClock(nowSeconds, zone);
      let at;
      if (mon) {
        const mo = MONTHS.indexOf(mon.toLowerCase()) + 1;
        if (!mo) return null;
        at = epochFromWall(today.y, mo, Number(day), h, mi, zone);
        if (at <= nowSeconds) {
          if (nowSeconds - at < JUST_PASSED_SECONDS) return 'passed';
          at = epochFromWall(today.y + 1, mo, Number(day), h, mi, zone);
        }
      } else {
        at = epochFromWall(today.y, today.mo, today.d, h, mi, zone);
        if (at <= nowSeconds) {
          if (nowSeconds - at < JUST_PASSED_SECONDS) return 'passed';
          const next = new Date(Date.UTC(today.y, today.mo - 1, today.d + 1));
          at = epochFromWall(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), h, mi, zone);
        }
      }
      if (at > nowSeconds && at - nowSeconds < 8 * 86400) return at;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * For the runner after a pass: `{ scope, when }` of the limit that closed it, where scope is
 * `account` or a model family and when is an epoch, 'reset' (already lifted) or 'unknown'.
 * A readable reset wins over an unreadable one; null when no line is a limit message.
 */
export function limitInfo(text, nowSeconds) {
  const lines = String(text ?? '').split('\n').filter(isLimitLine);
  if (!lines.length) return null;
  const r = parseResets(text, nowSeconds, () => true);
  if (r.scope) return { scope: r.scope, when: r.at === 'passed' ? 'reset' : r.at };
  return { scope: limitScope(lines[0]), when: 'unknown' };
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** `--model`'s value when it is a family or `unknown`, else ''. */
function modelArg(argv) {
  const m = String(arg(argv, '--model') ?? '').toLowerCase();
  return RECORD_MODELS.includes(m) ? m : '';
}

function runAsCommand() {
  try {
    return Boolean(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (runAsCommand()) {
  const argv = process.argv.slice(2);
  const now = Number(arg(argv, '--now')) || Math.floor(Date.now() / 1000);
  const stdin = () => { try { return readFileSync(0, 'utf8'); } catch { return ''; } };
  try {
    if (argv[0] === 'plan') {
      const file = arg(argv, '--record');
      const cutoff = Number(arg(argv, '--cutoff'));
      const r = plan({
        names: stdin().split('\n'),
        first: arg(argv, '--first') ?? '',
        record: file ? readRecord(file, now) : {},
        nowSeconds: now,
        cutoff: Number.isInteger(cutoff) && cutoff >= 50 && cutoff <= 100 ? cutoff : null,
        model: modelArg(argv),
      });
      console.log(r.line);
    } else if (argv[0] === 'mark') {
      const account = arg(argv, '--account');
      const until = Number(arg(argv, '--until'));
      if (!account || !ACCOUNT_RE.test(account) || !Number.isFinite(until) || !arg(argv, '--record')) process.exit(2);
      const model = modelArg(argv);
      if (arg(argv, '--model') && !model) process.exit(2);
      markOut(arg(argv, '--record'), account, until, now, model);
    } else if (argv[0] === 'earliest' || argv[0] === 'unmark') {
      const file = arg(argv, '--record');
      if (!file) process.exit(2);
      if (argv[0] === 'unmark') {
        const account = arg(argv, '--account');
        if (!account || !ACCOUNT_RE.test(account)) process.exit(2);
        unmarkOut(file, account, now);
      } else {
        const r = plan({ names: stdin().split('\n'), first: arg(argv, '--first') ?? '', record: readRecord(file, now), nowSeconds: now, model: modelArg(argv) });
        if (r.earliest) console.log(r.earliest);
      }
    } else if (argv[0] === 'mountain-time') {
      const at = Number(arg(argv, '--at'));
      if (!Number.isFinite(at)) process.exit(2);
      console.log(mountainTime(at, now));
    } else if (argv[0] === 'limit-reset') {
      // Prints nothing when no line is Claude's limit message; "unknown" when one
      // is but its reset cannot be read; else the reset epoch.
      const text = stdin();
      const at = parseLimitReset(text, now);
      if (at === 'passed') console.log('reset');
      else if (at) console.log(at);
      else if (text.split('\n').some((l) => isLimitLine(l) && limitScope(l) === 'account')) console.log('unknown');
    } else if (argv[0] === 'limit-info') {
      const info = limitInfo(stdin(), now);
      if (info) console.log(`${info.scope} ${info.when}`);
    } else if (argv[0] === 'model-family') {
      // `<family|unknown> set` for a model chosen in Settings, `<family|unknown> default` for Claude's own.
      const given = arg(argv, '--model') ?? 'default';
      if (given === 'default') {
        console.log(`${defaultModelFamily({ projectDir: arg(argv, '--project') ?? '', home: arg(argv, '--home') ?? homedir() })} default`);
      } else {
        console.log(`${modelFamily(given) ?? UNKNOWN_MODEL} set`);
      }
    } else {
      console.error('usage: claudeAccounts.mjs plan|earliest|unmark|mark|limit-reset|limit-info|model-family|mountain-time ...');
      process.exit(2);
    }
  } catch (err) {
    console.error(`claudeAccounts: ${err && err.message ? err.message : err}`);
    process.exit(1);
  }
}
