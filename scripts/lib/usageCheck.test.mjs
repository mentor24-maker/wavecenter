// The usage check (WC-371): scripts/lib/usageCheck.mjs and scripts/lib/usage_check.sh.
// The parsing and the verdict are pure functions; the shell function is run for
// real in bash with a stand-in `claude` and a stand-in project config.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, cutoffFrom, formatLine, mountainTime, verdictFor, windowsFrom, CLAUDE_ARGS } from "./usageCheck.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NOW = 1798060000;
const event = (five, seven, r5 = NOW + 3200, r7 = NOW + 350000) => JSON.stringify({
  type: "rate_limit_event",
  rate_limit_info: { status: "allowed", unifiedWindows: { five_hour: { utilization: five, resetsAt: r5 }, seven_day: { utilization: seven, resetsAt: r7 } } },
});
const stream = (...lines) => ["{\"type\":\"system\"}", ...lines, "{\"type\":\"result\"}"].join("\n");
const W = (five, seven, r5 = NOW + 3200, r7 = NOW + 350000) => ({ five_hour: { utilization: five, resetsAt: r5 }, seven_day: { utilization: seven, resetsAt: r7 } });

test("both windows under the cutoff: under, with the percentages", () => {
  const r = verdictFor(W(0.35, 0.12), 95, NOW);
  assert.equal(r.verdict, "under");
  assert.equal(r.seconds, 0);
  assert.equal(r.line, "usage five-hour 35%, weekly 12%, under the 95% cutoff");
});

test("five-hour over: sleeps until the five-hour reset, with a margin, in Mountain time", () => {
  const r = verdictFor(W(0.97, 0.4), 95, NOW);
  assert.equal(r.verdict, "over");
  assert.equal(r.seconds, 3200 + 30);
  assert.match(r.line, /^usage five-hour 97%, weekly 40%, at or over the 95% cutoff; Claude not started; sleeping until the five-hour window resets at \d{1,2}:\d{2} [AP]M MT$/);
});

test("weekly over: sleeps until the weekly reset, naming the weekday", () => {
  const r = verdictFor(W(0.2, 0.96), 95, NOW);
  assert.equal(r.verdict, "over");
  assert.equal(r.seconds, 350000 + 30);
  assert.match(r.line, /the weekly window resets at (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2}:\d{2} [AP]M MT$/);
});

test("both over: waits for the later reset", () => {
  const r = verdictFor(W(0.99, 0.99), 95, NOW);
  assert.equal(r.seconds, 350000 + 30);
});

test("exactly at the cutoff counts as over; just under does not", () => {
  assert.equal(verdictFor(W(0.95, 0.1), 95, NOW).verdict, "over");
  assert.equal(verdictFor(W(0.949, 0.1), 95, NOW).verdict, "under");
  assert.equal(verdictFor(W(0.97, 0.1), 97, NOW).verdict, "over");
});

test("an over window whose reset time has passed is unknown, never a stop", () => {
  const r = verdictFor(W(0.99, 0.1, NOW - 10), 95, NOW);
  assert.equal(r.verdict, "unknown");
  assert.equal(r.seconds, 0);
  assert.match(r.line, /so the pass runs as before$/);
});

test("a reset time further off than the window is long (milliseconds, say) is unknown", () => {
  const ms = verdictFor(W(0.99, 0.1, (NOW + 3200) * 1000), 95, NOW);
  assert.equal(ms.verdict, "unknown");
  assert.match(ms.line, /further off than the window is long, so the pass runs as before$/);
  const week = verdictFor(W(0.1, 0.99, NOW + 3200, NOW + 8 * 86400), 95, NOW);
  assert.equal(week.verdict, "unknown");
  assert.equal(verdictFor(W(0.1, 0.99, NOW + 3200, NOW + 6.5 * 86400), 95, NOW).verdict, "over");
});

test("the log prints the figure the decision used: 94.9% is not shown as 95%", () => {
  const r = verdictFor(W(0.949, 0.5), 95, NOW);
  assert.equal(r.verdict, "under");
  assert.match(r.line, /^usage five-hour 94\.9%, weekly 50%, under the 95% cutoff$/);
});

test("windowsFrom reads the last rate_limit_event and skips lines that are not JSON", () => {
  const out = stream("not json at all", "{broken", event(0.1, 0.1), "", event(0.93, 0.34, 1798063200, 1798416000));
  assert.deepEqual(windowsFrom(out), W(0.93, 0.34, 1798063200, 1798416000));
});

test("windowsFrom: no rate_limit_event, or a missing or odd window, is a problem", () => {
  assert.match(windowsFrom(stream()).problem, /no rate_limit_event/);
  assert.match(windowsFrom("").problem, /no rate_limit_event/);
  assert.match(windowsFrom(JSON.stringify({ type: "rate_limit_event", rate_limit_info: {} })).problem, /five_hour/);
  assert.match(windowsFrom(event("0.9", 0.1)).problem, /five_hour/);
  assert.match(windowsFrom(event(0.1, 0.1, "soon")).problem, /five_hour/);
});

test("cutoffFrom: the Settings line, 95 when missing or bad, 100 is accepted", () => {
  assert.deepEqual(cutoffFrom("wake.relay=60\nusage.stop-at=97\n"), { cutoff: 97, note: null });
  assert.deepEqual(cutoffFrom("usage.stop-at=100"), { cutoff: 100, note: null });
  assert.deepEqual(cutoffFrom("usage.stop-at=50"), { cutoff: 50, note: null });
  for (const text of ["", "wake.relay=60", "usage.stop-at=49", "usage.stop-at=101", "usage.stop-at=abc", "usage.stop-at=", "usage.stop-at=9.5"]) {
    const r = cutoffFrom(text);
    assert.equal(r.cutoff, 95, text);
    assert.match(r.note, /using 95%/, text);
  }
});

test("check: a bad cutoff line still runs at 95, and the output line says so", () => {
  const r = check({ readSettings: () => ({ status: 0, stdout: "usage.stop-at=7\n" }), runClaude: () => ({ status: 0, stdout: stream(event(0.5, 0.5)) }), now: () => NOW });
  assert.equal(r.verdict, "under");
  assert.match(r.line, /under the 95% cutoff \(usage\.stop-at=7 is not a whole number/);
});

test("check: a cutoff of 100 is off, and Claude is never run", () => {
  let ran = false;
  const r = check({ readSettings: () => ({ status: 0, stdout: "usage.stop-at=100\n" }), runClaude: () => { ran = true; return { stdout: "" }; }, now: () => NOW });
  assert.equal(ran, false);
  assert.equal(r.verdict, "under");
  assert.match(r.line, /check is off/);
});

test("check: every failure is unknown, never over", () => {
  const settings = () => ({ status: 0, stdout: "usage.stop-at=95\n" });
  const cases = [
    () => ({ status: null, stdout: "", error: Object.assign(new Error("x"), { code: "ETIMEDOUT" }) }),
    () => ({ status: null, stdout: "", error: Object.assign(new Error("x"), { code: "ENOENT" }) }),
    () => ({ status: 1, stdout: "garbage" }),
    () => { throw new Error("boom"); },
  ];
  for (const runClaude of cases) {
    const r = check({ readSettings: settings, runClaude, now: () => NOW });
    assert.equal(r.verdict, "unknown");
    assert.equal(r.seconds, 0);
    assert.match(r.line, /so the pass runs as before$/);
  }
  // Settings unreadable: unknown, and Claude is never run.
  let ran = false;
  for (const readSettings of [() => ({ status: 1, stdout: "" }), () => ({ status: null, stdout: "", error: Object.assign(new Error("x"), { code: "ETIMEDOUT" }) })]) {
    const r = check({ readSettings, runClaude: () => { ran = true; return { stdout: stream(event(0.99, 0.1)) }; }, now: () => NOW });
    assert.equal(r.verdict, "unknown");
    assert.equal(r.seconds, 0);
    assert.match(r.line, /the settings could not be read, so the pass runs as before$/);
  }
  assert.equal(ran, false);
});

test("the output is one line: <verdict> <seconds> <sentence>", () => {
  const out = formatLine(verdictFor(W(0.35, 0.12), 95, NOW));
  assert.equal(out, "under 0 usage five-hour 35%, weekly 12%, under the 95% cutoff");
  assert.ok(!out.includes("\n"));
});

test("the Claude run is the tiny one: haiku, no tools, no MCP, no saved session", () => {
  assert.ok(CLAUDE_ARGS.includes("haiku"));
  assert.deepEqual(CLAUDE_ARGS.slice(CLAUDE_ARGS.indexOf("--tools"), CLAUDE_ARGS.indexOf("--tools") + 2), ["--tools", ""]);
  for (const f of ["--strict-mcp-config", "--no-session-persistence", "--verbose"]) assert.ok(CLAUDE_ARGS.includes(f), f);
});

test("mountainTime says MT and a clock time", () => {
  assert.match(mountainTime(NOW + 3600, NOW), /^\d{1,2}:\d{2} [AP]M MT$/);
});

test("no file in the check imports Spirality's code", () => {
  for (const f of ["usageCheck.mjs", "usage_check.sh"]) {
    const text = readFileSync(join(REPO, "scripts", "lib", f), "utf8");
    assert.ok(!/from\s+['"][^'"]*spirality/i.test(text), f);
    assert.ok(!/source\s+[^\n]*spirality/i.test(text), f);
  }
});

// ---- the shell function, run for real ----

const TOKEN = "sk-ant-oat01-NOT-A-REAL-TOKEN-wc371";

/** Runs run_usage_check against a scratch copy of the repo's scripts, a stand-in claude and a chosen config. */
function runShell({ config, claudeBody, cutoffLine = "usage.stop-at=95" }) {
  const scratch = mkdtempSync(join(tmpdir(), "wc-usage-sh-"));
  try {
    const repo = join(scratch, "repo");
    mkdirSync(join(repo, "scripts"), { recursive: true });
    cpSync(join(REPO, "scripts", "lib"), join(repo, "scripts", "lib"), { recursive: true });
    cpSync(join(REPO, "scripts", "door"), join(repo, "scripts", "door"), { recursive: true });
    cpSync(join(REPO, "scripts", "project_config.mjs"), join(repo, "scripts", "project_config.mjs"));
    writeFileSync(join(repo, "package.json"), JSON.stringify({ type: "module" }));
    writeFileSync(join(repo, "spirality.project.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(REPO, "spirality.project.json"), "utf8")), ...config }));
    // The check reads the cutoff by `npm run wavecenter -- settings`; a stand-in npm answers it.
    const bin = join(scratch, "bin");
    mkdirSync(bin);
    const npm = join(bin, "npm");
    writeFileSync(npm, `#!/bin/bash\necho '${cutoffLine}'\n`);
    chmodSync(npm, 0o755);
    const claude = join(bin, "claude");
    writeFileSync(claude, `#!/bin/bash\nprintf '%s\\n' "$*" > "${scratch}/claude-args"\nprintf '%s' "\${CLAUDE_CODE_OAUTH_TOKEN-unset}" > "${scratch}/claude-env"\n${claudeBody}\n`);
    chmodSync(claude, 0o755);
    const script = [
      `REPO=${JSON.stringify(repo)}`,
      `CLAUDE_BIN=${JSON.stringify(claude)}`,
      `CLAUDE_TOKEN=${JSON.stringify(TOKEN)}`,
      `source "$REPO/scripts/lib/usage_check.sh"`,
      "run_usage_check",
      `printf '%s|%s|%s' "$USAGE_VERDICT" "$USAGE_SECONDS" "$USAGE_LINE" > "${scratch}/result"`,
      `bash -c 'printf "%s" "\${CLAUDE_CODE_OAUTH_TOKEN-unset}"' > "${scratch}/child-saw"`,
    ].join("\n");
    const r = spawnSync("bash", ["-c", script], { env: { PATH: `${bin}:${process.env.PATH}`, HOME: process.env.HOME, TMPDIR: scratch }, encoding: "utf8" });
    const file = (n) => { try { return readFileSync(join(scratch, n), "utf8"); } catch { return ""; } };
    return { out: r.stdout + r.stderr, result: file("result"), claudeArgs: file("claude-args"), claudeEnv: file("claude-env"), childSaw: file("child-saw") };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const now = Math.floor(Date.now() / 1000);
const live = (five, seven) => `printf '%s\\n' '${event(five, seven, now + 3600, now + 300000)}'`;

test("shell: usageLimitSleep missing or false runs nothing and says nothing", () => {
  for (const config of [{ usageLimitSleep: null }, { usageLimitSleep: false }]) {
    const r = runShell({ config, claudeBody: live(0.99, 0.99) });
    assert.equal(r.result, "off|0|");
    assert.equal(r.claudeArgs, "", "Claude must not run");
    assert.equal(r.out, "");
  }
});

test("shell: under the cutoff, and the token reaches Claude's environment only", () => {
  const r = runShell({ config: { usageLimitSleep: true }, claudeBody: live(0.35, 0.12) });
  assert.match(r.result, /^under\|0\|usage five-hour 35%, weekly 12%, under the 95% cutoff$/);
  assert.equal(r.claudeEnv, TOKEN, "Claude signs in with the pass's own token");
  assert.ok(!r.claudeArgs.includes(TOKEN), "the token is on no command line");
  assert.ok(!r.result.includes(TOKEN) && !r.out.includes(TOKEN), "the token is in no output");
  assert.equal(r.childSaw, "unset", "the token was not exported to the runner's own environment");
});

test("shell: over the cutoff gives a sleep length and the sentence", () => {
  const r = runShell({ config: { usageLimitSleep: true }, claudeBody: live(0.97, 0.4) });
  const [verdict, seconds, line] = r.result.split("|");
  assert.equal(verdict, "over");
  assert.ok(Number(seconds) > 3000 && Number(seconds) < 3700, seconds);
  assert.match(line, /^usage five-hour 97%, weekly 40%, at or over the 95% cutoff; Claude not started; sleeping until the five-hour window resets at /);
});

test("shell: the Settings cutoff is honoured (97 lets 96% run)", () => {
  const r = runShell({ config: { usageLimitSleep: true }, claudeBody: live(0.96, 0.4), cutoffLine: "usage.stop-at=97" });
  assert.match(r.result, /^under\|0\|.*under the 97% cutoff$/);
});

test("shell: Claude printing nothing useful is unknown and the pass runs", () => {
  const r = runShell({ config: { usageLimitSleep: true }, claudeBody: "echo 'not json'; exit 1" });
  assert.match(r.result, /^unknown\|0\|usage unknown: Claude printed no rate_limit_event, so the pass runs as before$/);
});
