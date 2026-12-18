// WC-357: a lane's lock is held only by a live runner of that lane. These
// run scripts/lib/lock_holder.sh in real bash against a temporary folder.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HELPER = join(dirname(fileURLToPath(import.meta.url)), "lock_holder.sh");

function scratch() {
  return mkdtempSync(join(tmpdir(), "lockholder-"));
}

// Run a bash snippet with the helper loaded; resolves to { out, code }.
function bash(snippet) {
  const r = spawnSync("bash", ["-c", `source "${HELPER}"\n${snippet}`], { encoding: "utf8" });
  return { out: r.stdout + r.stderr, code: r.status };
}

function writeLock(dir, pid, match) {
  mkdirSync(dir);
  writeFileSync(join(dir, "pid"), `${pid}\n`);
  if (match) writeFileSync(join(dir, "match"), `${match}\n`);
}

// A real process that is not a runner.
function otherProgram() {
  return spawn("sleep", ["30"], { stdio: "ignore" });
}

test("a lock with a dead pid is cleared, logged and taken", () => {
  const d = scratch();
  const lock = join(d, "a.lock");
  const log = join(d, "a.log");
  writeLock(lock, 2147483000, "fake_runner\\.sh");
  const r = bash(`lock_acquire "${lock}" "fake_runner\\.sh" "${log}"; echo "rc=$?"`);
  assert.match(r.out, /rc=0/);
  assert.match(r.out, /STALE lock .*pid 2147483000 is gone/);
  assert.match(readFileSync(log, "utf8"), /STALE lock/);
  rmSync(d, { recursive: true });
});

test("a lock whose pid is another live program is cleared and logged in one line", () => {
  const d = scratch();
  const lock = join(d, "b.lock");
  const log = join(d, "b.log");
  const other = otherProgram();
  try {
    writeLock(lock, other.pid, "fake_runner\\.sh +loop-build");
    const r = bash(`lock_acquire "${lock}" "fake_runner\\.sh +loop-build" "${log}"; echo "rc=$?"`);
    assert.match(r.out, /rc=0/);
    assert.match(r.out, new RegExp(`pid ${other.pid} is now some other program`));
    assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 1);
    assert.equal(readFileSync(join(lock, "pid"), "utf8").trim() === String(other.pid), false);
  } finally {
    other.kill();
    rmSync(d, { recursive: true });
  }
});

test("a lock held by a live runner of the same lane is respected", () => {
  const d = scratch();
  const lock = join(d, "c.lock");
  const script = join(d, "fake_runner.sh");
  writeFileSync(script, "#!/bin/bash\nsleep 30\n");
  chmodSync(script, 0o755);
  const holder = spawn("bash", [script, "loop-build"], { stdio: "ignore" });
  try {
    writeLock(lock, holder.pid, "fake_runner\\.sh +loop-build( |$)");
    const r = bash(`lock_acquire "${lock}" "fake_runner\\.sh +loop-build( |$)"; echo "rc=$? holder=$LOCK_HOLDER_PID"`);
    assert.match(r.out, new RegExp(`rc=1 holder=${holder.pid}`));
    assert.equal(readFileSync(join(lock, "pid"), "utf8").trim(), String(holder.pid), "the lock was left alone");
    // The same runner running another lane is not this lane's holder.
    assert.equal(bash(`lock_is_held "${lock}"; echo $?`).out.trim(), "0");
    writeFileSync(join(lock, "match"), "fake_runner\\.sh +loop-review( |$)\n");
    assert.equal(bash(`lock_is_held "${lock}"; echo $?`).out.trim(), "1");
  } finally {
    holder.kill();
    rmSync(d, { recursive: true });
  }
});

test("a lock with no recorded pid is stale", () => {
  const d = scratch();
  const lock = join(d, "d.lock");
  mkdirSync(lock);
  const r = bash(`lock_acquire "${lock}" "x"; echo "rc=$?"`);
  assert.match(r.out, /no pid was recorded/);
  assert.match(r.out, /rc=0/);
  rmSync(d, { recursive: true });
});

test("two runners finding the same stale lock at once: only one takes it", async () => {
  const d = scratch();
  const lock = join(d, "e.lock");
  const other = otherProgram();
  try {
    writeLock(lock, other.pid, "racer");
    // Each racer stays alive for a moment after taking the lock, and its own
    // command line carries the word "racer", so the loser sees a live holder.
    const racer = () =>
      new Promise((resolve) => {
        const p = spawn(
          "bash",
          ["-c", `source "${HELPER}"; lock_acquire "${lock}" "racer"; rc=$?; echo "rc=$rc"; [ $rc -eq 0 ] && sleep 2; : racer`],
          { stdio: ["ignore", "pipe", "ignore"] },
        );
        let out = "";
        p.stdout.on("data", (c) => (out += c));
        p.on("close", () => resolve(out));
      });
    const results = await Promise.all([racer(), racer(), racer()]);
    const codes = results.map((o) => o.match(/rc=(\d)/)[1]).sort();
    assert.deepEqual(codes, ["0", "1", "1"], `outputs: ${JSON.stringify(results)}`);
  } finally {
    other.kill();
    rmSync(d, { recursive: true });
  }
});

test("a takeover lock left behind by a dead takeover does not block for good", () => {
  const d = scratch();
  const lock = join(d, "f.lock");
  writeLock(lock, 2147483000, "x");
  mkdirSync(`${lock}.takeover`);
  const old = new Date(Date.now() - 5 * 60 * 1000);
  utimesSync(`${lock}.takeover`, old, old);
  const r = bash(`lock_acquire "${lock}" "x"; echo "rc=$?"`);
  assert.match(r.out, /rc=0/);
  assert.equal(existsSync(`${lock}.takeover`), false);
  rmSync(d, { recursive: true });
});

test("the three lane scripts all take their locks through the helper", () => {
  const scripts = join(dirname(HELPER), "..");
  for (const f of ["loop_runner.sh", "project_lane_runner.sh", "run_relay.sh"]) {
    const text = readFileSync(join(scripts, f), "utf8");
    assert.match(text, /lock_acquire "\$LOCK"/, `${f} takes its own lock through lock_acquire`);
    assert.match(text, /lock_acquire_waiting "\$SYNC_LOCK"/, `${f} takes the sync lock through the helper`);
    assert.doesNotMatch(text, /kill -0/, `${f} must not trust a bare kill -0`);
  }
});
