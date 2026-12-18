// read_lane_doppler_token (scripts/lib/lane_doppler.sh, WC-358): every lane
// pass reads Doppler with a token that sees wavecenter/dev only, taken from a
// file the project config names. Each case runs the real function in bash
// against a temporary folder and checks the one log line it gives, that the
// token's value never reaches that line, stdout or stderr, and that it is
// never exported by the helper itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TOKEN = "dp.st.dev.NOT-A-REAL-TOKEN-wc358";
const FALLBACK = "this pass runs on this machine's own Doppler login";

/** Runs the helper. `arg`: a function of the scratch folder giving the path argument, or "none" for no argument. */
function read(setup, arg) {
  const scratch = mkdtempSync(join(tmpdir(), "wc-lane-doppler-"));
  try {
    const path = setup(scratch);
    const call = arg === "none" ? "read_lane_doppler_token" : `read_lane_doppler_token ${JSON.stringify(path)}`;
    const script = [
      `REPO=${JSON.stringify(REPO)}`,
      `source "$REPO/scripts/lib/lane_doppler.sh"`,
      call,
      `printf '%s' "$LANE_DOPPLER_LINE" > "${scratch}/line"`,
      `printf '%s' "$LANE_DOPPLER_TOKEN" > "${scratch}/token"`,
      `bash -c 'printf "%s" "\${LANE_DOPPLER_TOKEN-unset}"' > "${scratch}/child-saw"`,
    ].join("\n");
    const r = spawnSync("bash", ["-c", script], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: scratch },
      encoding: "utf8",
    });
    const file = (n) => { try { return readFileSync(join(scratch, n), "utf8"); } catch { return ""; } };
    return { code: r.status, out: r.stdout + r.stderr, line: file("line"), token: file("token"), childSaw: file("child-saw"), path };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function assertNoLeak(r) {
  assert.ok(!r.line.includes(TOKEN), `the log line carries the token: ${r.line}`);
  assert.ok(!r.out.includes(TOKEN), `the output carries the token: ${r.out}`);
  assert.equal(r.childSaw, "unset", "the helper exported the token to child processes");
}

test("a token file present: the token is read and the line says the lanes' own token is used", () => {
  const r = read((d) => { const f = join(d, "lanes.token"); writeFileSync(f, `${TOKEN}\n`); return f; });
  assert.equal(r.code, 0);
  assert.equal(r.token, TOKEN, "the trailing newline is dropped");
  assert.equal(r.line, `this pass uses the lanes' own Doppler token (${r.path})`);
  assertNoLeak(r);
});

test("a token file missing: no token, one plain line, the pass is not stopped", () => {
  const r = read((d) => join(d, "nope.token"));
  assert.equal(r.code, 0);
  assert.equal(r.token, "");
  assert.equal(r.line, `the lanes' Doppler token file ${r.path} does not exist; ${FALLBACK}`);
  assertNoLeak(r);
});

test("a token file empty or only blanks: no token, the line says it is empty", () => {
  const r = read((d) => { const f = join(d, "empty.token"); writeFileSync(f, " \n\n"); return f; });
  assert.equal(r.code, 0);
  assert.equal(r.token, "");
  assert.equal(r.line, `the lanes' Doppler token file ${r.path} is empty; ${FALLBACK}`);
  assertNoLeak(r);
});

test("a token file that cannot be read: no token, the line says so", { skip: process.getuid?.() === 0 }, () => {
  const r = read((d) => { const f = join(d, "locked.token"); writeFileSync(f, TOKEN); chmodSync(f, 0o000); return f; });
  assert.equal(r.code, 0);
  assert.equal(r.token, "");
  assert.equal(r.line, `the lanes' Doppler token file ${r.path} cannot be read; ${FALLBACK}`);
  assertNoLeak(r);
});

test("an empty path (the setting unset): no token, the line says no file is set", () => {
  const r = read(() => "");
  assert.equal(r.code, 0);
  assert.equal(r.token, "");
  assert.equal(r.line, `the project config sets no dopplerLaneTokenFile; ${FALLBACK}`);
  assertNoLeak(r);
});

test("with no path given, the helper asks the project config, and the line names that file", () => {
  const r = read(() => "", "none");
  assert.equal(r.code, 0);
  // The test machine may or may not have the file; either way the line names it and nothing leaks.
  assert.match(r.line, /Doppler token/);
  assert.match(r.line, /wavecenter\/lanes\.doppler-token|sets no dopplerLaneTokenFile/);
  assertNoLeak(r);
});

test("the project config names the token file, and the shell reader prints it", () => {
  const r = spawnSync("node", [join(REPO, "scripts", "project_config.mjs"), "dopplerLaneTokenFile"], { cwd: REPO, encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.match(r.stdout.trim(), /^\/.+\/\.config\/wavecenter\/lanes\.doppler-token$/);
});

test("each lane runner sources the helper and exports the token inside the pass only", () => {
  for (const f of ["loop_runner.sh", "project_lane_runner.sh", "run_relay.sh"]) {
    const text = readFileSync(join(REPO, "scripts", f), "utf8");
    assert.match(text, /lib\/lane_doppler\.sh/, `${f} does not source the helper`);
    assert.match(text, /export DOPPLER_TOKEN="\$LANE_DOPPLER_TOKEN"/, `${f} does not hand the token to the pass`);
    assert.match(text, /\$LANE_DOPPLER_LINE/, `${f} does not log which Doppler token the pass used`);
  }
});
