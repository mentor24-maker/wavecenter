import test from "node:test";
import assert from "node:assert/strict";
import { holdShift, stripFloats, displacedFor, emptyStrip, orphanedErrors, stripReducer, workingFor, type StripAction } from "./messageStrip.ts";

const run = (...actions: StripAction[]) => actions.reduce(stripReducer, emptyStrip);
const error = (scope: string, text: string): StripAction => ({ type: "show", kind: "error", text, scope });
const success = (scope: string, text: string): StripAction => ({ type: "show", kind: "success", text, scope });

test("a failure followed by a success elsewhere is still readable", () => {
  const s = run(error("role:a", "Not saved. Ann's role was not changed."), success("role:b", "Ben's role saved."));
  assert.equal(s.current?.text, "Ben's role saved.");
  assert.deepEqual(displacedFor(s, "role:a").map((m) => m.text), ["Not saved. Ann's role was not changed."]);
});

test("a displaced error goes only on its ×", () => {
  const s = run(error("role:a", "bad"), success("role:b", "ok"));
  const id = s.displaced[0].id;
  assert.equal(stripReducer(s, { type: "dismiss", id }).displaced.length, 0);
  // Closing the success does not touch it.
  assert.equal(stripReducer(s, { type: "dismiss", id: s.current!.id }).displaced.length, 1);
});

test("a displaced error goes when the same action is tried again, and not for another action", () => {
  const s = run(error("role:a", "bad"), success("role:b", "ok"));
  assert.equal(stripReducer(s, { type: "retry", scope: "role:a" }).displaced.length, 0);
  assert.equal(stripReducer(s, { type: "retry", scope: "role:b" }).displaced.length, 1);
});

test("an error in the strip stays when a success for another action closes; retry clears it", () => {
  const s = run(error("x", "bad"));
  assert.equal(s.current?.kind, "error");
  assert.equal(stripReducer(s, { type: "retry", scope: "x" }).current, null);
});

test("one error replaced by another error is kept beside its own form", () => {
  const s = run(error("a", "first"), error("b", "second"));
  assert.equal(s.current?.text, "second");
  assert.equal(displacedFor(s, "a")[0].text, "first");
});

test("the same action's newer result replaces its older one, shown once", () => {
  const s = run(error("a", "first"), error("a", "again"), success("a", "fine"));
  assert.equal(s.displaced.length, 0);
  assert.equal(s.current?.text, "fine");
});

test("a result survives with no row to hold it: the state belongs to the page, not the row", () => {
  const s = run(success("proposal:p1", "“Idea” deleted."));
  assert.equal(s.current?.text, "“Idea” deleted.");
});

test("a slow step keeps its working line until it ends, whatever else is shown", () => {
  const s = run({ type: "begin", scope: "role:a", text: "Saving…" }, error("role:b", "bad"), success("role:c", "ok"));
  assert.equal(workingFor(s, "role:a"), "Saving…");
  assert.equal(workingFor(stripReducer(s, { type: "end", scope: "role:a" }), "role:a"), null);
});

test("a kept error whose form or row is gone is drawn by the strip, and not twice", () => {
  const s = run(error("proposal:a", "Ann's edit was not saved."), success("proposal:b", "Added."));
  // Its form is on screen: the form draws it, the strip does not.
  assert.equal(orphanedErrors(s, ["proposal:a"]).length, 0);
  // Cancelled, deleted or filtered away: the strip draws it, until its ×.
  assert.deepEqual(orphanedErrors(s, ["proposal:b"]).map((m) => m.text), ["Ann's edit was not saved."]);
  assert.equal(orphanedErrors(stripReducer(s, { type: "dismiss", id: s.displaced[0].id }), []).length, 0);
});

test("a slow step shows its working line at once: it is started outside any transition", async () => {
  const { readFileSync } = await import("node:fs");
  for (const file of ["../members/RolePicker.tsx", "../teams/MeetingManager.tsx", "../teams/TeamManager.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    // Every transition in the file awaits a step that was started before it.
    const parts = source.split("startTransition(async");
    assert.ok(parts.length > 1, `${file} has a transition`);
    for (let i = 1; i < parts.length; i++) {
      const inside = parts[i].slice(0, parts[i].indexOf("\n    });"));
      assert.doesNotMatch(inside, /messages\.track\(/, `${file}: track must start before the transition`);
      assert.match(parts[i - 1].slice(-400), /messages\.track\(/, `${file}: a working line starts before transition ${i}`);
    }
  }
});

test("a refused new meeting has one steady scope, and saved news uses the meeting's id", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../teams/MeetingManager.tsx", import.meta.url), "utf8");
  assert.match(source, /const scope = savedId \? `meeting:\$\{savedId\}` : `meeting:new:\$\{team\.id\}:\$\{date\}`;/);
  assert.doesNotMatch(source, /Math\.random\(\)/);
  const css = readFileSync(new URL("../globals.css", import.meta.url), "utf8");
  assert.match(css, /\.message-strip\.in-dialog \{ position: sticky; top: 0;/);
});

test("the strip takes room at the top and floats once the reader has scrolled", () => {
  assert.equal(stripFloats(0), false);
  assert.equal(stripFloats(8), false);
  assert.equal(stripFloats(300), true);
});

test("a row is held still when layout above it grows, except at the top of the page", () => {
  assert.equal(holdShift(400, 470, 1300), 70);
  assert.equal(holdShift(400, 400, 1300), 0);
  assert.equal(holdShift(400, 442, 0), 0);
});

test("a long unbroken title wraps inside the strip and a kept error, and the close button keeps its size", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../globals.css", import.meta.url), "utf8");
  assert.match(css, /\.message-strip-item > span[^{]*\{[^}]*min-width: 0;[^}]*overflow-wrap: anywhere/);
  assert.match(css, /\.kept-error[^{]*\{[^}]*overflow-wrap: anywhere/);
  assert.match(css, /\.message-close \{[^}]*flex: none/);
});
