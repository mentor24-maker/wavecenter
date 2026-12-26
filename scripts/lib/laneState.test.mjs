// WC-390: lane_state tells a sleeping lane runner from a working one. These
// run scripts/lib/lane_state.sh in real bash with the process list faked, so
// no live lane is needed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HELPER = join(dirname(fileURLToPath(import.meta.url)), "lane_state.sh");
const T0 = 1_800_000_000; // when the log was last written

// kids: what the runner's children are, one per line ("" = none at all).
function state({ kids, logLines, now = T0 + 60, pid = "123", age = 600 }) {
  const d = mkdtempSync(join(tmpdir(), "lanestate-"));
  const log = join(d, "lane.log");
  if (logLines !== null) {
    writeFileSync(log, logLines.join("\n") + "\n");
    utimesSync(log, T0, T0);
  }
  const script = `source "${HELPER}"
lane_children() { printf '%s' "$KIDS"; }
LANE_NOW=${now} LANE_RUNNER_AGE=${age} LANE_RETRY_DELAY=0 lane_state "${pid}" "${log}"`;
  const r = spawnSync("bash", ["-c", script], { encoding: "utf8", env: { ...process.env, KIDS: kids } });
  return r.stdout.trim();
}

const SLEEPING = "[loop-runner] 10:00:00 sleeping 600s before the next /loop-build (a wake ends it early)";

test("only a sleep child and a fresh sleeping line: asleep, due at log time + n", () => {
  assert.equal(state({ kids: "sleep\n", logLines: ["START", SLEEPING] }), `asleep ${T0 + 600}`);
});

test("the handoff lane's plain sleeping line (no wake note) also reads as asleep", () => {
  const line = "[loop-runner] 10:00:00 sleeping 600s before the next /loop-handoff";
  assert.equal(state({ kids: "sleep\n", logLines: [line] }), `asleep ${T0 + 600}`);
});

test("a child that is not sleep: working", () => {
  assert.equal(state({ kids: "claude\n", logLines: [SLEEPING] }), "working");
  assert.equal(state({ kids: "sleep\nclaude\n", logLines: [SLEEPING] }), "working");
});

test("a sleep child but the due time has passed: waiting on the sync lock, working", () => {
  assert.equal(state({ kids: "sleep\n", logLines: [SLEEPING], now: T0 + 700, age: 800 }), "working");
});

test("1 to 10 seconds past due: never asleep (cannot tell), then working", () => {
  for (const over of [1, 5, 10]) {
    assert.equal(state({ kids: "sleep\n", logLines: [SLEEPING], now: T0 + 600 + over, age: 800 }), "unknown");
  }
  assert.equal(state({ kids: "sleep\n", logLines: [SLEEPING], now: T0 + 611, age: 800 }), "working");
});

test("a runner restarted after the log's last write: its sleeping line is the old one, cannot tell", () => {
  assert.equal(state({ kids: "sleep\n", logLines: [SLEEPING], age: 30 }), "unknown");
});

test("a runner age that cannot be read: cannot tell", () => {
  assert.equal(state({ kids: "sleep\n", logLines: [SLEEPING], age: "x" }), "unknown");
});

test("a sleep child but the last line is not a sleeping line: working", () => {
  assert.equal(state({ kids: "sleep\n", logLines: [SLEEPING, "[loop-runner] 10:10:00 START /loop-build"] }), "working");
});

test("no child at all, even after looking again: cannot tell", () => {
  assert.equal(state({ kids: "", logLines: [SLEEPING] }), "unknown");
});

test("no child at first, then a sleep child: looked again and found it", () => {
  const d = mkdtempSync(join(tmpdir(), "lanestate-"));
  const log = join(d, "lane.log");
  writeFileSync(log, SLEEPING + "\n");
  utimesSync(log, T0, T0);
  const script = `source "${HELPER}"
C="${d}/count"; : > "$C"
lane_children() { echo x >> "$C"; [ "$(wc -l < "$C")" -ge 3 ] && echo sleep; return 0; }
LANE_NOW=${T0 + 60} LANE_RUNNER_AGE=600 LANE_RETRY_DELAY=0 lane_state 123 "${log}"`;
  const r = spawnSync("bash", ["-c", script], { encoding: "utf8" });
  assert.equal(r.stdout.trim(), `asleep ${T0 + 600}`);
});

test("a sleep child and a missing log: cannot tell (a new runner looks the same)", () => {
  assert.equal(state({ kids: "sleep\n", logLines: null }), "unknown");
});

test("a sleep child and an empty log: cannot tell", () => {
  assert.equal(state({ kids: "sleep\n", logLines: [] }), "unknown");
});

test("a pid that is not a number: cannot tell", () => {
  assert.equal(state({ kids: "sleep\n", logLines: [SLEEPING], pid: "" }), "unknown");
});

test("lane_state starts, stops and deletes nothing: it only reads", () => {
  const src = spawnSync("grep", ["-E", "\\b(kill|rm|mv|touch|launchctl)\\b", HELPER], { encoding: "utf8" }).stdout;
  // comments may mention words; code lines may not
  const code = src.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#"));
  assert.deepEqual(code, []);
});
