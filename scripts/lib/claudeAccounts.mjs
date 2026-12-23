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
 *   node claudeAccounts.mjs mark  --record <file> --account <A> --until <epoch>
 *   node claudeAccounts.mjs limit-reset [--now <epoch>]   (a pass's last lines on stdin)
 *     → <epoch> when Claude's own limit message carries the reset, else nothing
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

/** `{ line }` for the runner: `none`, `try A B`, or `sleep <seconds> <sentence>`. */
export function plan({ names, first = '', record = {}, nowSeconds, cutoff = 95 }) {
  const accounts = accountsFrom(names, first);
  if (!accounts.length) return { line: 'none' };
  const free = accounts.filter((a) => !(record[a] > nowSeconds));
  if (free.length) return { line: `try ${free.join(' ')}` };
  const earliest = Math.min(...accounts.map((a) => record[a]));
  const seconds = Math.max(1, Math.ceil(earliest - nowSeconds));
  return { line: `sleep ${seconds} every Claude account is at or over the ${cutoff}% cutoff; sleeping until ${mountainTime(earliest, nowSeconds)}` };
}

/** The reset epoch in Claude's own limit message (`... limit reached|<epoch>`), or null. */
export function limitResetFrom(text, nowSeconds) {
  const m = /limit reached\|(\d{10})\b/i.exec(String(text ?? ''));
  if (!m) return null;
  const at = Number(m[1]);
  return at > nowSeconds && at - nowSeconds < 8 * 86400 ? at : null;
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
        cutoff: Number.isInteger(cutoff) && cutoff >= 50 && cutoff <= 100 ? cutoff : 95,
      });
      console.log(r.line);
    } else if (argv[0] === 'mark') {
      const account = arg(argv, '--account');
      const until = Number(arg(argv, '--until'));
      if (!account || !ACCOUNT_RE.test(account) || !Number.isFinite(until) || !arg(argv, '--record')) process.exit(2);
      markOut(arg(argv, '--record'), account, until, now);
    } else if (argv[0] === 'limit-reset') {
      const at = limitResetFrom(stdin(), now);
      if (at) console.log(at);
    } else {
      console.error('usage: claudeAccounts.mjs plan|mark|limit-reset ...');
      process.exit(2);
    }
  } catch (err) {
    console.error(`claudeAccounts: ${err && err.message ? err.message : err}`);
    process.exit(1);
  }
}
