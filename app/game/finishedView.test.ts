import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_FINISHED_SORT, filterFinished, isFiltering, nextSort, sortFinished, type ViewFinished,
} from "./finishedView.ts";

const task = (id: string, title: string, createdAt: string, completedAt: string | null, points: number): ViewFinished => ({
  id, title, createdAt, completedAt, points,
});

// In the order the page reads them: most recently finished first, unrecorded last.
const TASKS = [
  task("a", "Write the spec", "2026-11-03T10:00:00Z", "2026-11-20T10:00:00Z", 5),
  task("b", "buy paint", "2026-11-10T10:00:00Z", "2026-11-12T10:00:00Z", 1),
  task("c", "Call Ana", "2026-11-01T10:00:00Z", "2026-11-05T10:00:00Z", 3),
  task("d", "Old task", "2026-10-01T10:00:00Z", null, 2),
];
const ids = (ts: ViewFinished[]) => ts.map((t) => t.id).join("");

test("the default order is most recently finished first", () => {
  assert.deepEqual(DEFAULT_FINISHED_SORT, { key: "finished", ascending: false });
  assert.equal(ids(sortFinished(TASKS, DEFAULT_FINISHED_SORT)), "abcd");
});

test("a second click on a heading reverses it; a new heading starts its own way", () => {
  assert.deepEqual(nextSort(DEFAULT_FINISHED_SORT, "finished"), { key: "finished", ascending: true });
  assert.deepEqual(nextSort(DEFAULT_FINISHED_SORT, "points"), { key: "points", ascending: true });
  assert.deepEqual(nextSort({ key: "points", ascending: true }, "points"), { key: "points", ascending: false });
  assert.deepEqual(nextSort(DEFAULT_FINISHED_SORT, "title"), { key: "title", ascending: true });
  assert.deepEqual(nextSort(DEFAULT_FINISHED_SORT, "started"), { key: "started", ascending: false });
});

test("a task with no finish time sorts last on Finished, either way", () => {
  assert.equal(ids(sortFinished(TASKS, { key: "finished", ascending: true })), "cbad");
  assert.equal(ids(sortFinished(TASKS, { key: "finished", ascending: false })), "abcd");
});

test("Started sorts by when the task was made", () => {
  assert.equal(ids(sortFinished(TASKS, { key: "started", ascending: false })), "bacd");
  assert.equal(ids(sortFinished(TASKS, { key: "started", ascending: true })), "dcab");
});

test("Task sorts A–Z ignoring capitals; Points sorts by number", () => {
  assert.equal(ids(sortFinished(TASKS, { key: "title", ascending: true })), "bcda");
  assert.equal(ids(sortFinished(TASKS, { key: "title", ascending: false })), "adcb");
  assert.equal(ids(sortFinished(TASKS, { key: "points", ascending: true })), "bdca");
  assert.equal(ids(sortFinished(TASKS, { key: "points", ascending: false })), "acdb");
});

test("ties keep the order they came in", () => {
  const tied = [task("x", "Same", "2026-11-01T00:00:00Z", null, 1), task("y", "same", "2026-11-01T00:00:00Z", null, 1)];
  assert.equal(ids(sortFinished(tied, { key: "title", ascending: false })), "xy");
  assert.equal(ids(sortFinished(tied, { key: "finished", ascending: true })), "xy");
});

test("the filter narrows by title, ignoring capitals and spaces around it", () => {
  assert.equal(ids(filterFinished(TASKS, "PAINT")), "b");
  assert.equal(ids(filterFinished(TASKS, "  a ")), "bcd");
  assert.equal(ids(filterFinished(TASKS, "zzzz")), "");
  assert.equal(filterFinished(TASKS, "   "), TASKS);
  assert.equal(isFiltering(" "), false);
  assert.equal(isFiltering("x"), true);
});
