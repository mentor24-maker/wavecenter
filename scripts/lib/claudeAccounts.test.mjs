// Which Claude account a lane pass signs in to (WC-374): scripts/lib/claudeAccounts.mjs
// (order, the shared record, Claude's limit message) and scripts/lib/claude_accounts.sh
// (select_claude_account, run for real in bash with a stand-in doppler, claude and npm).
// Account names here are made up; no real one belongs in this repository.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accountsFrom, isLimitLine, limitResetFrom, parseLimitReset, parseRecord, plan, recordText, markOut, readRecord } from "./claudeAccounts.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NOW = 1798060000;
const P = "CLAUDE_CODE_OAUTH_TOKEN_";

test("order: the account CLAUDE_ACCOUNT names first (any case), the others by name", () => {
  const names = ["SUPABASE_URL", "CLAUDE_CODE_OAUTH_TOKEN", `${P}MOSS`, `${P}ASH`, `${P}FERN`, "CLAUDE_ACCOUNT"];
  assert.deepEqual(accountsFrom(names, "fern"), ["FERN", "ASH", "MOSS"]);
  assert.deepEqual(accountsFrom(names, ""), ["ASH", "FERN", "MOSS"]);
  assert.deepEqual(accountsFrom(names, "nobody"), ["ASH", "FERN", "MOSS"]);
});

test("order: the bare CLAUDE_CODE_OAUTH_TOKEN and odd names are not accounts", () => {
  assert.deepEqual(accountsFrom(["CLAUDE_CODE_OAUTH_TOKEN", `${P}`, `${P}A-B`, `${P}A B`], ""), []);
});

test("plan: none stored is none; one over goes to the next; all over sleeps until the earliest reset", () => {
  const names = [`${P}ASH`, `${P}FERN`];
  assert.equal(plan({ names: ["SUPABASE_URL"], record: {}, nowSeconds: NOW }).line, "none");
  assert.equal(plan({ names, first: "FERN", record: {}, nowSeconds: NOW }).line, "try FERN ASH");
  assert.equal(plan({ names, first: "FERN", record: { FERN: NOW + 100 }, nowSeconds: NOW }).line, "try ASH");
  const all = plan({ names, first: "FERN", record: { FERN: NOW + 900, ASH: NOW + 400 }, nowSeconds: NOW, cutoff: 97 });
  assert.match(all.line, /^sleep 400 every Claude account is at or over the 97% cutoff; sleeping until \d{1,2}:\d{2} [AP]M MT$/);
});

test("record: an entry whose reset has passed is dropped, so that account is tried in its place again", () => {
  const rec = parseRecord("FERN 1798059000\nASH 1798060500\njunk\nBAD-NAME 1798060500\n", NOW);
  assert.deepEqual(rec, { ASH: 1798060500 });
  assert.equal(plan({ names: [`${P}ASH`, `${P}FERN`], first: "FERN", record: rec, nowSeconds: NOW }).line, "try FERN");
});

test("record: written whole, holds names and times only, and keeps the later reset", () => {
  const dir = mkdtempSync(join(tmpdir(), "wc-acc-rec-"));
  try {
    const file = join(dir, "x-claude-accounts-out");
    markOut(file, "ASH", NOW + 500, NOW);
    markOut(file, "FERN", NOW + 900, NOW);
    markOut(file, "ASH", NOW + 300, NOW);
    assert.equal(readFileSync(file, "utf8"), `ASH ${NOW + 500}\nFERN ${NOW + 900}\n`);
    assert.deepEqual(readRecord(file, NOW), { ASH: NOW + 500, FERN: NOW + 900 });
    assert.deepEqual(readdirSync(dir), ["x-claude-accounts-out"], "no temp file left behind");
    assert.equal(recordText({}), "");
    assert.deepEqual(readRecord(join(dir, "missing"), NOW), {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("limitResetFrom: reads the epoch after `limit reached|`, and nothing else", () => {
  assert.equal(limitResetFrom(`Claude AI usage limit reached|${NOW + 7200}`, NOW), NOW + 7200);
  assert.equal(limitResetFrom("You've hit your limit · resets 3pm", NOW), null);
  assert.equal(limitResetFrom(`usage limit reached|${NOW - 5}`, NOW), null);
});

test("isLimitLine: the real wording on the Mini, and only a line that starts with it", () => {
  for (const l of [
    "You've hit your weekly limit · resets 5pm (America/Denver)",
    "You've hit your weekly limit · resets Nov 8 at 5pm (America/Denver)",
    "You've hit your session limit · resets 11:20pm (America/Denver)",
    "You've hit your limit · resets 3pm (America/Denver)",
    "Claude AI usage limit reached|1700000000",
  ]) assert.equal(isLimitLine(l), true, l);
  assert.equal(isLimitLine("The report says: You've hit your weekly limit · resets 5pm"), false);
  assert.equal(isLimitLine("nothing to see"), false);
});

test("limitResetFrom: reads the real 'resets ...' wording in its own time zone", () => {
  const now = Date.UTC(2026, 11, 23, 20, 0) / 1000; // 1:00 PM Dec 23 in Denver (MST, UTC-7)
  const at = (y, mo, d, h, mi) => Date.UTC(y, mo, d, h, mi) / 1000;
  assert.equal(limitResetFrom("You've hit your weekly limit · resets 5pm (America/Denver)", now), at(2026, 11, 24, 0, 0));
  assert.equal(limitResetFrom("You've hit your session limit · resets 11:20pm (America/Denver)", now), at(2026, 11, 24, 6, 20));
  assert.equal(limitResetFrom("You've hit your session limit · resets 12am (America/Denver)", now), at(2026, 11, 24, 7, 0));
  // an hour already past today means tomorrow
  assert.equal(limitResetFrom("You've hit your session limit · resets 11am (America/Denver)", now), at(2026, 11, 24, 18, 0));
  assert.equal(limitResetFrom("You've hit your weekly limit · resets Dec 26 at 5pm (America/Denver)", now), at(2026, 11, 27, 0, 0));
  assert.equal(limitResetFrom("not a limit line · resets 5pm (America/Denver)", now), null);
  assert.equal(limitResetFrom("You've hit your weekly limit · resets 5pm (Nowhere/Land)", now), null);
});

// ---- the shell function, run for real ----

const TOK = (a) => `sk-ant-oat01-NOT-A-REAL-TOKEN-wc374-${a}`;
const event = (five, seven, r5, r7) => JSON.stringify({
  type: "rate_limit_event",
  rate_limit_info: { status: "allowed", unifiedWindows: { five_hour: { utilization: five, resetsAt: r5 }, seven_day: { utilization: seven, resetsAt: r7 } } },
});

/**
 * Runs select_claude_account in bash. `secrets` is { NAME: value }; `usage` is
 * { ACCOUNT: fiveHourUtilization } for the stand-in claude, which answers by the
 * token it is signed in with. `record` is the record file's starting text.
 */
function select({ secrets, usage = {}, record = null, limitFile = null, limitText = null, beforeSecond = null, pinNow = null }) {
  const scratch = mkdtempSync(join(tmpdir(), "wc-acc-sh-"));
  try {
    const repo = join(scratch, "repo");
    mkdirSync(join(repo, "scripts"), { recursive: true });
    cpSync(join(REPO, "scripts", "lib"), join(repo, "scripts", "lib"), { recursive: true });
    cpSync(join(REPO, "scripts", "door"), join(repo, "scripts", "door"), { recursive: true });
    cpSync(join(REPO, "scripts", "project_config.mjs"), join(repo, "scripts", "project_config.mjs"));
    writeFileSync(join(repo, "package.json"), JSON.stringify({ type: "module" }));
    writeFileSync(join(repo, "spirality.project.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(REPO, "spirality.project.json"), "utf8")), usageLimitSleep: true }));
    const logDir = join(scratch, "logs");
    mkdirSync(logDir);
    if (record != null) writeFileSync(join(logDir, "wc-test-claude-accounts-out"), record);
    const bin = join(scratch, "bin");
    mkdirSync(bin);
    const exe = (name, body) => { writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
    exe("npm", "echo 'usage.stop-at=95'");
    // The stand-in doppler: the names (never values) as JSON, and `secrets get NAME`.
    const json = JSON.stringify(Object.fromEntries(Object.keys(secrets).map((k) => [k, {}])));
    const cases = Object.entries(secrets).map(([k, v]) => `  ${k}) printf '%s\\n' '${v}' ;;`).join("\n");
    exe("doppler", `printf '%s\\n' "$*" >> "${scratch}/doppler-args"
if [[ " $* " == *" --only-names "* ]]; then printf '%s' '${json}'; exit 0; fi
if [ "$1 $2" = "secrets get" ]; then
case "$3" in
${cases}
  *) echo "Doppler Error: Could not find requested secret: $3" >&2; exit 1 ;;
esac
fi`);
    const now = Math.floor(Date.now() / 1000);
    const byToken = Object.entries(usage).map(([a, five]) => `  ${TOK(a)}) printf '%s\\n' '${event(five, 0.1, now + 3600, now + 300000)}' ;;`).join("\n");
    exe("claude", `printf '%s\\n' "$*" >> "${scratch}/claude-args"
case "\${CLAUDE_CODE_OAUTH_TOKEN-}" in
${byToken}
  *) echo 'no usage' ;;
esac`);
    const script = [
      `REPO=${JSON.stringify(repo)}`, "SLUG=wc-test", `LOG_DIR=${JSON.stringify(logDir)}`, `LOG=${JSON.stringify(join(scratch, "log"))}`,
      `CLAUDE_BIN=${JSON.stringify(join(bin, "claude"))}`, `DOPPLER_BIN=${JSON.stringify(join(bin, "doppler"))}`,
      `source "$REPO/scripts/lib/claude_token.sh"`, `source "$REPO/scripts/lib/usage_check.sh"`, `source "$REPO/scripts/lib/claude_accounts.sh"`,
      "select_claude_account",
      `printf '%s|%s|%s|%s|%s' "$CLAUDE_ACCOUNT_USED" "$USAGE_VERDICT" "$USAGE_SECONDS" "$USAGE_LINE" "$TOKEN_LINE" > "${scratch}/result"`,
      `printf '%s' "$CLAUDE_TOKEN" > "${scratch}/token"`,
      `printf '%s' "$CLAUDE_TOKEN_KEY" > "${scratch}/key"`,
      `bash -c 'printf "%s" "\${CLAUDE_TOKEN-unset}\${CLAUDE_CODE_OAUTH_TOKEN-unset}"' > "${scratch}/child-saw"`,
      ...(limitFile ? [`CLAUDE_ACCOUNT_USED=\${CLAUDE_ACCOUNT_USED:-}`, `mark_account_if_limit_closed ${JSON.stringify(limitFile.replace("$SCRATCH", scratch))}`] : []),
    ].join("\n");
    if (limitFile) writeFileSync(limitFile.replace("$SCRATCH", scratch), limitText ?? "...\nClaude AI usage limit reached|" + (now + 5000) + "\n");
    const r = spawnSync("bash", ["-c", script], { env: { PATH: `${bin}:${process.env.PATH}`, HOME: process.env.HOME, TMPDIR: scratch, ...(pinNow ? { CLAUDE_ACCOUNTS_NOW: String(pinNow) } : {}) }, encoding: "utf8" });
    const file = (n) => { try { return readFileSync(join(scratch, n), "utf8"); } catch { return ""; } };
    const [account, verdict, seconds, usageLine, tokenLine] = file("result").split("|");
    const rec = join(logDir, "wc-test-claude-accounts-out");
    return {
      account, verdict, seconds: Number(seconds), usageLine, tokenLine, token: file("token"), key: file("key"), childSaw: file("child-saw"),
      out: r.stdout + r.stderr, log: file("log"), record: existsSync(rec) ? readFileSync(rec, "utf8") : null,
      claudeArgs: file("claude-args"), dopplerArgs: file("doppler-args"), now,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const two = { [`${P}ASH`]: TOK("ASH"), [`${P}FERN`]: TOK("FERN"), CLAUDE_ACCOUNT: "fern" };

test("shell: the account CLAUDE_ACCOUNT names is used first, and the sign-in line names the account, never the token", () => {
  const r = select({ secrets: two, usage: { FERN: 0.3, ASH: 0.3 } });
  assert.equal(r.account, "FERN");
  assert.equal(r.verdict, "under");
  assert.equal(r.token, TOK("FERN"));
  assert.equal(r.key, `${P}FERN`);
  assert.equal(r.tokenLine, `this pass signs in to Claude with ${P}FERN (account FERN) from Doppler wavecenter/dev`);
  assert.equal(r.childSaw, "unsetunset", "the token was not exported to the runner's environment");
});

test("shell: the first account over the cutoff is marked out and the next account is used", () => {
  const r = select({ secrets: two, usage: { FERN: 0.97, ASH: 0.3 } });
  assert.equal(r.account, "ASH");
  assert.equal(r.token, TOK("ASH"));
  const until = Number(/^FERN (\d+)\n$/.exec(r.record)?.[1]);
  assert.ok(until > r.now + 3000 && until < r.now + 3700, `FERN is out until its five-hour reset: ${r.record}`);
  assert.match(r.log, /usage check \(account FERN\): usage five-hour 97%/);
});

test("shell: an account already in the record is not checked again", () => {
  const r = select({ secrets: two, usage: { FERN: 0.1, ASH: 0.3 }, record: `FERN ${Math.floor(Date.now() / 1000) + 3000}\n` });
  assert.equal(r.account, "ASH");
  assert.ok(!r.log.includes("account FERN"), "FERN was not asked about");
});

test("shell: a record entry whose reset has passed puts that account back in its place", () => {
  const r = select({ secrets: two, usage: { FERN: 0.1, ASH: 0.3 }, record: `FERN ${Math.floor(Date.now() / 1000) - 60}\n` });
  assert.equal(r.account, "FERN");
});

test("shell: every account over: sleep until the earliest reset, with the one-line sentence", () => {
  const r = select({ secrets: two, usage: { FERN: 0.97, ASH: 0.99 } });
  assert.equal(r.verdict, "over");
  assert.equal(r.account, "");
  assert.equal(r.token, "");
  assert.ok(r.seconds > 3000 && r.seconds < 3700, String(r.seconds));
  assert.match(r.usageLine, /^every Claude account is at or over the 95% cutoff; sleeping until \d{1,2}:\d{2} [AP]M MT$/);
});

test("shell: every account in the record and still over: one check of the earliest account, then the same sleep", () => {
  const t = Math.floor(Date.now() / 1000);
  const r = select({ secrets: two, usage: { FERN: 0.97, ASH: 0.99 }, record: `FERN ${t + 2000}\nASH ${t + 900}\n` });
  assert.equal(r.verdict, "over");
  assert.ok(r.seconds > 1900 && r.seconds <= 2000, `sleeps until FERN, now the earliest: ${r.seconds}`);
  assert.equal(r.claudeArgs.trim().split("\n").length, 1, "exactly one Claude run");
  assert.match(r.log, /usage check \(account ASH\)/);
});

test("shell: every account in the record but the check is off or the cutoff is raised: the earliest account is used and dropped from the record", () => {
  const t = Math.floor(Date.now() / 1000);
  const r = select({ secrets: two, usage: { FERN: 0.3, ASH: 0.3 }, record: `FERN ${t + 2000}\nASH ${t + 900}\n` });
  assert.equal(r.account, "ASH");
  assert.equal(r.verdict, "under");
  assert.equal(r.token, TOK("ASH"));
  assert.equal(r.record, `FERN ${t + 2000}\n`);
});

test("limitResetFrom: a time-only reset that passed seconds ago means the limit is lifted; a long-past one rolls to tomorrow", () => {
  const line = "You've hit your session limit · resets 5pm (America/Denver)";
  const five = Date.parse("2026-12-23T17:00:00-07:00") / 1000;
  assert.equal(parseLimitReset(line, five + 20), "passed");
  assert.equal(limitResetFrom(line, five + 20), null);
  assert.equal(parseLimitReset(line, five + 7200), five + 86400);
  const r = spawnSync("node", [join(REPO, "scripts/lib/claudeAccounts.mjs"), "limit-reset", "--now", String(five + 20)], { input: line, encoding: "utf8" });
  assert.equal(r.stdout.trim(), "reset");
});

test("plan: with every account in the record and no cutoff learned, the number is left out", () => {
  const all = plan({ names: ["CLAUDE_CODE_OAUTH_TOKEN_FERN"], record: { FERN: NOW + 400 }, nowSeconds: NOW });
  assert.match(all.line, /^sleep 400 every Claude account is at or over the cutoff; sleeping until /);
});

test("shell: a pass Claude's own limit closed marks its account out until the reset in its message", () => {
  const r = select({ secrets: two, usage: { FERN: 0.3, ASH: 0.3 }, limitFile: "$SCRATCH/pass-out" });
  assert.equal(r.account, "FERN");
  const until = Number(/^FERN (\d+)\n$/.exec(r.record)?.[1]);
  assert.ok(until >= r.now + 4990 && until <= r.now + 5010, `out until the epoch in Claude's message: ${r.record}`);
  assert.match(r.log, /Claude's own usage limit closed this pass; account FERN is out until (\w{3} )?\d{1,2}:\d{2} [AP]M MT$/m);
  assert.equal(r.claudeArgs.trim().split("\n").length, 1, "only the pass's own usage check ran Claude");
});

test("a dated reset that passed seconds ago marks nothing; the next-day roll is exact across a clock change", () => {
  const line = "You've hit your weekly limit · resets Nov 8 at 5pm (America/Denver)";
  const at = Date.parse("2026-11-08T17:00:00-07:00") / 1000;
  assert.equal(parseLimitReset(line, at + 20), "passed");
  const t = "You've hit your session limit · resets 5pm (America/Denver)";
  const before = Date.parse("2026-10-31T18:00:00-06:00") / 1000; // clocks go back at 2am Nov 1
  assert.equal(parseLimitReset(t, before), Date.parse("2026-11-01T17:00:00-07:00") / 1000);
});

test("no token appears on a command line, in a log, in the output or in the record", () => {
  for (const args of [{ secrets: two, usage: { FERN: 0.97, ASH: 0.3 } }, { secrets: two, usage: { FERN: 0.97, ASH: 0.99 } }]) {
    const r = select(args);
    for (const a of ["FERN", "ASH"]) {
      for (const [where, text] of Object.entries({ out: r.out, log: r.log, record: r.record ?? "", claudeArgs: r.claudeArgs, dopplerArgs: r.dopplerArgs, usageLine: r.usageLine, tokenLine: r.tokenLine })) {
        assert.ok(!text.includes(TOK(a)), `${a}'s token is in ${where}`);
      }
    }
  }
});

test("the runners use select_claude_account and mark a pass Claude's limit closed", () => {
  for (const f of ["loop_runner.sh", "project_lane_runner.sh"]) {
    const text = readFileSync(join(REPO, "scripts", f), "utf8");
    assert.match(text, /source "\$REPO\/scripts\/lib\/claude_accounts\.sh"/, f);
    assert.match(text, /\n\s+select_claude_account\n/, f);
    assert.match(text, /\n\s+mark_account_if_limit_closed "\$PASS_OUT"\n/, f);
  }
});

test("no file here imports or sources Spirality's code, ", () => {
  for (const f of ["claudeAccounts.mjs", "claude_accounts.sh"]) {
    const text = readFileSync(join(REPO, "scripts", "lib", f), "utf8");
    assert.ok(!/from\s+['"][^'"]*spirality/i.test(text), f);
    assert.ok(!/source\s+[^\n]*spirality/i.test(text), f);
  }
});

const mt = (iso) => Date.parse(iso) / 1000;

test("shell: the real weekly and session limit wording marks the account out; a quoting report does not (clock pinned, so no time of day breaks it)", () => {
  const cases = [
    ["You've hit your weekly limit · resets 5pm (America/Denver)", mt("2026-12-23T14:00:00-07:00")],
    ["You've hit your session limit · resets 11:20pm (America/Denver)", mt("2026-12-23T14:00:00-07:00")],
    ["You've hit your weekly limit · resets Nov 8 at 5pm (America/Denver)", mt("2026-11-08T14:00:00-07:00")],
    // The two hours a day the unpinned test used to fail in: a reset that named 5pm / 11:20pm, read just after it.
    ["You've hit your weekly limit · resets 5pm (America/Denver)", mt("2026-12-23T17:20:00-07:00"), false],
    ["You've hit your session limit · resets 11:20pm (America/Denver)", mt("2026-12-23T23:40:00-07:00"), false],
    ["You've hit your weekly limit · resets Nov 8 at 5pm (America/Denver)", mt("2026-11-08T17:20:00-07:00"), false],
  ];
  for (const [line, pinNow, marks = true] of cases) {
    const r = select({ secrets: two, usage: { FERN: 0.3, ASH: 0.3 }, limitFile: "$SCRATCH/pass-out", limitText: `work\n${line}\n`, pinNow });
    const why = `${line} at ${new Date(pinNow * 1000).toISOString()}`;
    if (marks) {
      assert.match(r.log, /Claude's own usage limit closed this pass; account FERN is out until (\w{3} )?\d{1,2}:\d{2} [AP]M MT$/m, why);
      assert.match(r.record, /^FERN /m, why);
    } else {
      // Just passed (within the hour): that limit is already lifted, so nothing is marked.
      assert.doesNotMatch(r.log, /usage limit closed this pass/, why);
      assert.doesNotMatch(r.record ?? "", /^FERN /m, why);
    }
  }
  const q = select({ secrets: two, usage: { FERN: 0.3, ASH: 0.3 }, limitFile: "$SCRATCH/pass-out", limitText: "Report: the log said You've hit your weekly limit · resets 5pm (America/Denver)\n", pinNow: mt("2026-12-23T14:00:00-07:00") });
  assert.doesNotMatch(q.log, /usage limit closed this pass/);
});
