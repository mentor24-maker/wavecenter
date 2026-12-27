import test from "node:test";
import assert from "node:assert/strict";
import { matchesSearch, nextColumnSort, sortRows } from "./tableSort.ts";

const rows = [{ n: "Team 10", c: 3 }, { n: "team 2", c: 1 }, { n: "", c: 2 }];

test("sorts text ignoring case, numbers in order, empty last both ways", () => {
  const up = sortRows(rows, { key: "n", ascending: true }, (r, k) => r[k as "n"]).map((r) => r.n);
  assert.deepEqual(up, ["team 2", "Team 10", ""]);
  const down = sortRows(rows, { key: "n", ascending: false }, (r, k) => r[k as "n"]).map((r) => r.n);
  assert.deepEqual(down, ["Team 10", "team 2", ""]);
});

test("sorts numbers by value and keeps the order with no sort", () => {
  assert.deepEqual(sortRows(rows, { key: "c", ascending: false }, (r) => r.c).map((r) => r.c), [3, 2, 1]);
  assert.equal(sortRows(rows, null, (r) => r.c), rows);
});

test("a click sorts, a second click turns it round, another column starts fresh", () => {
  const a = nextColumnSort(null, "n", true);
  assert.deepEqual(a, { key: "n", ascending: true });
  assert.deepEqual(nextColumnSort(a, "n", true), { key: "n", ascending: false });
  assert.deepEqual(nextColumnSort(a, "c", false), { key: "c", ascending: false });
});

test("search needs every word, any case", () => {
  assert.ok(matchesSearch("Fix the Roof", "roof FIX"));
  assert.ok(!matchesSearch("Fix the Roof", "roof door"));
  assert.ok(matchesSearch("anything", "  "));
});
