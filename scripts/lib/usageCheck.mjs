#!/usr/bin/env node
/**
 * usageCheck.mjs — WaveCenter's own check of how much of the Claude account's
 * usage is spent, run by the lanes' runners before a pass starts Claude (WC-371).
 *
 *   node scripts/lib/usageCheck.mjs
 *     → over 5400 usage five-hour 97%, weekly 40%, at or over the 95% cutoff; Claude not started; sleeping until the five-hour window resets at 3:00 PM MT
 *     → under 0 usage five-hour 35%, weekly 12%, under the 95% cutoff
 *     → unknown 0 <why it could not tell>, so the pass runs as before
 *
 * One line, always exit 0: the answer is the first word. Any failure is
 * `unknown`: the check never stops a pass on a guess.
 *
 * How: the cutoff is the tracker Settings page's `usage.stop-at` (read from
 * the door's `settings` output; a whole number 50..100, 95 when missing or
 * bad, 100 turns the check off with no Claude run). One tiny Claude run in an
 * empty temporary folder (so no project's rules load) prints a
 * `rate_limit_event` whose `unifiedWindows` hold `five_hour` and `seven_day`,
 * each `{ utilization: 0..1, resetsAt: <epoch seconds> }`. The account is
 * whichever one the environment signs in to: the runner puts the pass's own
 * CLAUDE_CODE_OAUTH_TOKEN in this one process's environment, never on a
 * command line, and this file never prints it.
 *
 * Written for WaveCenter. Spirality's usageProbe was read for design only.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');

export const DEFAULT_CUTOFF = 95;
export const CUTOFF_RANGE = { min: 50, max: 100 };
/** The tiny Claude run may take this long, in milliseconds. */
export const CLAUDE_TIMEOUT_MS = 90_000;
/** The settings read may take this long, in milliseconds. */
export const SETTINGS_TIMEOUT_MS = 60_000;
/** Extra seconds slept past a window's reset, so the check does not run just before it. */
export const RESET_MARGIN_SECONDS = 30;

export const CLAUDE_ARGS = [
  '-p', 'Reply with the single word ok.',
  '--model', 'haiku',
  '--output-format', 'stream-json',
  '--verbose',
  '--tools', '',
  '--strict-mcp-config',
  '--no-session-persistence',
];

const WINDOW_NAMES = { five_hour: 'five-hour', seven_day: 'weekly' };
/** How long each window is, in seconds; a reset further off than this (plus a margin) cannot be right. */
const WINDOW_SECONDS = { five_hour: 5 * 3600, seven_day: 7 * 86400 };
const HORIZON_MARGIN_SECONDS = 3600;

/**
 * The cutoff in the door's `settings` output (`usage.stop-at=<n>` lines):
 * `{ cutoff, note }`. A missing or bad line is 95 and the note says so.
 */
export function cutoffFrom(text) {
  const line = String(text ?? '').split('\n').map((l) => l.trim()).find((l) => l.startsWith('usage.stop-at='));
  if (line == null) return { cutoff: DEFAULT_CUTOFF, note: `no usage.stop-at line in the settings, using ${DEFAULT_CUTOFF}%` };
  const value = line.slice('usage.stop-at='.length);
  const n = /^[0-9]+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < CUTOFF_RANGE.min || n > CUTOFF_RANGE.max) {
    return { cutoff: DEFAULT_CUTOFF, note: `usage.stop-at=${value} is not a whole number from ${CUTOFF_RANGE.min} to ${CUTOFF_RANGE.max}, using ${DEFAULT_CUTOFF}%` };
  }
  return { cutoff: n, note: null };
}

/**
 * The two windows in the last `rate_limit_event` of Claude's stream-json
 * output: `{ five_hour, seven_day }` (each `{ utilization, resetsAt }`), or
 * `{ problem }` in words. Lines that are not JSON are skipped.
 */
export function windowsFrom(stdout) {
  let last = null;
  for (const raw of String(stdout ?? '').split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('{')) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event && event.type === 'rate_limit_event') last = event;
  }
  if (!last) return { problem: 'Claude printed no rate_limit_event' };
  const windows = last.rate_limit_info?.unifiedWindows;
  const out = {};
  for (const key of Object.keys(WINDOW_NAMES)) {
    const w = windows?.[key];
    if (!w || typeof w.utilization !== 'number' || !Number.isFinite(w.utilization) || w.utilization < 0 || w.utilization > 1.5
      || typeof w.resetsAt !== 'number' || !Number.isFinite(w.resetsAt)) {
      return { problem: `the rate_limit_event has no usable ${key} window` };
    }
    out[key] = { utilization: w.utilization, resetsAt: w.resetsAt };
  }
  return out;
}

/** "3:00 PM MT", with the weekday first when the time is more than 18 hours away. */
export function mountainTime(epochSeconds, nowSeconds) {
  const when = new Date(epochSeconds * 1000);
  const clock = when.toLocaleTimeString('en-US', { timeZone: 'America/Denver', hour: 'numeric', minute: '2-digit' }).replace(/[  ]/g, ' ');
  if (epochSeconds - nowSeconds > 18 * 3600) {
    const day = when.toLocaleDateString('en-US', { timeZone: 'America/Denver', weekday: 'short' });
    return `${day} ${clock} MT`;
  }
  return `${clock} MT`;
}

/** The figure the decision used: one decimal, so 94.9% never prints as 95%. */
const percent = (u) => {
  const p = Math.round(u * 1000) / 10;
  return Number.isInteger(p) ? String(p) : p.toFixed(1);
};
/** At or over: compared at 0.1% so 0.95 against 95 is exact. */
const atOrOver = (u, cutoff) => Math.round(u * 1000) / 10 >= cutoff;

/**
 * The verdict for two windows against the cutoff: `{ verdict, seconds, line }`.
 * Over when either window is at or over it; the sleep is until every window
 * that is over has reset. A reset time already passed is `unknown`.
 */
export function verdictFor(windows, cutoff, nowSeconds, note = null) {
  const summary = `usage five-hour ${percent(windows.five_hour.utilization)}%, weekly ${percent(windows.seven_day.utilization)}%`;
  const noted = (s) => (note ? `${s} (${note})` : s);
  const over = Object.keys(WINDOW_NAMES).filter((k) => atOrOver(windows[k].utilization, cutoff));
  if (!over.length) return { verdict: 'under', seconds: 0, line: noted(`${summary}, under the ${cutoff}% cutoff`) };
  const last = over.reduce((a, b) => (windows[b].resetsAt > windows[a].resetsAt ? b : a));
  const seconds = Math.ceil(windows[last].resetsAt - nowSeconds) + RESET_MARGIN_SECONDS;
  if (windows[last].resetsAt - nowSeconds > WINDOW_SECONDS[last] + HORIZON_MARGIN_SECONDS) {
    return { verdict: 'unknown', seconds: 0, line: noted(`${summary}, at or over the ${cutoff}% cutoff but the ${WINDOW_NAMES[last]} window's reset time is further off than the window is long, so the pass runs as before`) };
  }
  if (windows[last].resetsAt <= nowSeconds) {
    return { verdict: 'unknown', seconds: 0, line: noted(`${summary}, at or over the ${cutoff}% cutoff but the ${WINDOW_NAMES[last]} window's reset time has already passed, so the pass runs as before`) };
  }
  return {
    verdict: 'over',
    seconds,
    line: noted(`${summary}, at or over the ${cutoff}% cutoff; Claude not started; sleeping until the ${WINDOW_NAMES[last]} window resets at ${mountainTime(windows[last].resetsAt, nowSeconds)}`),
  };
}

/** The door's own `settings` command, run from this checkout. */
export function defaultReadSettings() {
  const r = spawnSync('npm', ['run', '--silent', 'wavecenter', '--', 'settings'], { cwd: REPO, encoding: 'utf8', timeout: SETTINGS_TIMEOUT_MS });
  return { status: r.status, stdout: r.stdout ?? '', error: r.error ?? null };
}

/** The tiny Claude run, in an empty temporary folder. */
export function defaultRunClaude() {
  const bin = process.env.CLAUDE_BIN || 'claude';
  const dir = mkdtempSync(join(tmpdir(), 'wc-usage-'));
  try {
    const r = spawnSync(bin, CLAUDE_ARGS, { cwd: dir, encoding: 'utf8', timeout: CLAUDE_TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024 });
    return { status: r.status, stdout: r.stdout ?? '', error: r.error ?? null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The whole check: `{ verdict, seconds, line }`. `readSettings`, `runClaude`
 * and `now` (epoch seconds) are stand-ins for tests. Never throws.
 */
export function check({ readSettings = defaultReadSettings, runClaude = defaultRunClaude, now = () => Math.floor(Date.now() / 1000) } = {}) {
  const unknown = (why) => ({ verdict: 'unknown', seconds: 0, line: `${why}, so the pass runs as before` });
  try {
    const s = readSettings();
    // A settings read that failed is not "no cutoff set": the real cutoff may
    // be 97 or 100, so a guess at 95 could stop a pass for days. Run as before.
    if (s.error || s.status !== 0) return unknown('usage unknown: the settings could not be read');
    const { cutoff, note } = cutoffFrom(s.stdout);
    if (cutoff >= 100) return { verdict: 'under', seconds: 0, line: 'the usage check is off (the cutoff is 100%)' };
    const r = runClaude();
    if (r.error?.code === 'ETIMEDOUT') return unknown(`usage unknown: the Claude run took longer than ${CLAUDE_TIMEOUT_MS / 1000}s`);
    if (r.error) return unknown(`usage unknown: Claude could not run (${r.error.code || r.error.message})`);
    const w = windowsFrom(r.stdout);
    if (w.problem) return unknown(`usage unknown: ${w.problem}`);
    return verdictFor(w, cutoff, now(), note);
  } catch (err) {
    return unknown(`usage unknown: the check failed (${err && err.message ? String(err.message).slice(0, 120) : 'no message'})`);
  }
}

/** The one output line: `<verdict> <seconds> <sentence>`. */
export function formatLine(r) {
  return `${r.verdict} ${r.seconds} ${r.line}`.replace(/\s*\n\s*/g, ' ');
}

function runAsCommand() {
  try {
    return Boolean(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (runAsCommand()) {
  console.log(formatLine(check()));
  process.exit(0);
}
