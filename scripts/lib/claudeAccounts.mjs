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
 *   node claudeAccounts.mjs plan  --record <file> [--first <account>] [--cutoff <n>] [--now <epoch>]   (names on stdin, one per line)
 *     → none                          no account stored: the caller keeps today's behaviour
 *     → try A B C                     the accounts not marked out, in order
 *     → sleep <seconds> <sentence>    every account is out
 *   node claudeAccounts.mjs earliest --record <file> [--first <account>]   (names on stdin): the account whose reset is earliest when every one is out
 *   node claudeAccounts.mjs unmark --record <file> --account <A>   (drops its entry: its limit was found lifted)
 *   node claudeAccounts.mjs mark  --record <file> --account <A> --until <epoch>
 *   node claudeAccounts.mjs mountain-time --at <epoch> [--now <epoch>]   (prints the time in Mountain time)
 *   node claudeAccounts.mjs limit-reset [--now <epoch>]   (a pass's last lines on stdin)
 *     → <epoch> when Claude's own limit message carries the reset; `reset` when it names a
 *       time that has only just passed (the limit is already lifted: mark nothing); `unknown`
 *       when it is a limit message with no readable reset; else nothing
 *
 * Written for WaveCenter; Spirality's code is not imported or copied.
 */
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mountainTime } from './usageCheck.mjs';

export const TOKEN_PREFIX = 'CLAUDE_CODE_OAUTH_TOKEN_';
/** An account name is the secret name's suffix: letters, digits, underscores. */
const ACCOUNT_RE = /^[A-Za-z0-9][A-Za-z0-9_]*$/;
/** A pass Claude's own limit closed, with no reset time in its words, marks the account out this long. */
export const LIMIT_FALLBACK_SECONDS = 3600;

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

/** The record's text → `{ ACCOUNT: resetEpoch }`, expired entries dropped, unreadable lines skipped. */
export function parseRecord(text, nowSeconds) {
  const out = {};
  for (const line of String(text ?? '').split('\n')) {
    const m = line.trim().match(/^(\S+)\s+(\d{9,12})$/);
    if (!m || !ACCOUNT_RE.test(m[1])) continue;
    const until = Number(m[2]);
    if (until > nowSeconds) out[m[1]] = Math.max(out[m[1]] ?? 0, until);
  }
  return out;
}

export function recordText(out) {
  return Object.keys(out).sort().map((a) => `${a} ${out[a]}\n`).join('');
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

export function markOut(file, account, until, nowSeconds) {
  const out = readRecord(file, nowSeconds);
  out[account] = Math.max(out[account] ?? 0, until);
  writeRecord(file, out);
}

/** Drops one account's entry (its limit was found to be lifted), writing the record whole. */
export function unmarkOut(file, account, nowSeconds) {
  const out = readRecord(file, nowSeconds);
  delete out[account];
  writeRecord(file, out);
}

/** `{ line, earliest }` for the runner: `none`, `try A B`, or `sleep <seconds> <sentence>`. */
export function plan({ names, first = '', record = {}, nowSeconds, cutoff = null }) {
  const accounts = accountsFrom(names, first);
  if (!accounts.length) return { line: 'none' };
  const free = accounts.filter((a) => !(record[a] > nowSeconds));
  if (free.length) return { line: `try ${free.join(' ')}` };
  const earliest = Math.min(...accounts.map((a) => record[a]));
  const earliestAccount = accounts.find((a) => record[a] === earliest);
  const seconds = Math.max(1, Math.ceil(earliest - nowSeconds));
  return { earliest: earliestAccount, line: `sleep ${seconds} every Claude account is at or over the ${cutoff ? `${cutoff}% ` : ''}cutoff; sleeping until ${mountainTime(earliest, nowSeconds)}` };
}

/**
 * A line that is Claude's own limit message: it STARTS with Claude's wording
 * ("You've hit your weekly limit · resets 5pm (America/Denver)", "You've hit
 * your session limit ...", "Claude AI usage limit reached|<epoch>"). A line that
 * merely quotes one (a pass's report) does not count.
 */
export function isLimitLine(line) {
  return /^\s*(?:you(?:['\u2019]ve| have) hit your (?:\w+ )?limit\b|(?:claude ai )?usage limit reached\b)/i.test(String(line ?? ''));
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

/** Like limitResetFrom, but returns 'passed' when the named reset has only just gone by. */
export function parseLimitReset(text, nowSeconds) {
  const lines = String(text ?? '').split('\n');
  for (const line of lines) {
    if (!isLimitLine(line)) continue;
    const e = /limit reached\|(\d{10})\b/i.exec(line);
    if (e) {
      const at = Number(e[1]);
      if (at > nowSeconds && at - nowSeconds < 8 * 86400) return at;
      if (at <= nowSeconds && nowSeconds - at < JUST_PASSED_SECONDS) return 'passed';
      continue;
    }
    const m = /resets (?:([a-z]{3})[a-z]* (\d{1,2}) at )?(\d{1,2})(?::(\d{2}))?\s*([ap])m\s*\(([^)]+)\)/i.exec(line);
    if (!m) continue;
    const [, mon, day, hr, min, ap, zone] = m;
    let h = Number(hr) % 12 + (ap.toLowerCase() === 'p' ? 12 : 0);
    const mi = Number(min ?? 0);
    try {
      const today = wallClock(nowSeconds, zone);
      let at;
      if (mon) {
        const mo = MONTHS.indexOf(mon.toLowerCase()) + 1;
        if (!mo) continue;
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
      continue;
    }
  }
  return null;
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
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
      });
      console.log(r.line);
    } else if (argv[0] === 'mark') {
      const account = arg(argv, '--account');
      const until = Number(arg(argv, '--until'));
      if (!account || !ACCOUNT_RE.test(account) || !Number.isFinite(until) || !arg(argv, '--record')) process.exit(2);
      markOut(arg(argv, '--record'), account, until, now);
    } else if (argv[0] === 'earliest' || argv[0] === 'unmark') {
      const file = arg(argv, '--record');
      if (!file) process.exit(2);
      if (argv[0] === 'unmark') {
        const account = arg(argv, '--account');
        if (!account || !ACCOUNT_RE.test(account)) process.exit(2);
        unmarkOut(file, account, now);
      } else {
        const r = plan({ names: stdin().split('\n'), first: arg(argv, '--first') ?? '', record: readRecord(file, now), nowSeconds: now });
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
      else if (text.split('\n').some(isLimitLine)) console.log('unknown');
    } else {
      console.error('usage: claudeAccounts.mjs plan|earliest|unmark|mark|limit-reset|mountain-time ...');
      process.exit(2);
    }
  } catch (err) {
    console.error(`claudeAccounts: ${err && err.message ? err.message : err}`);
    process.exit(1);
  }
}
