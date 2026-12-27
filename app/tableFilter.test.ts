import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesSearch, noMatchText, showingLabel } from "./tableFilter.ts";

test("an empty search matches everything", () => {
  assert.equal(matchesSearch("", "anything"), true);
  assert.equal(matchesSearch("   ", null), true);
});

test("a search ignores case and word order, and needs every word", () => {
  assert.equal(matchesSearch("DRAFT home", "Home page", "draft"), true);
  assert.equal(matchesSearch("draft missing", "Home page", "draft"), false);
});

test("a search looks across every column text, numbers included", () => {
  assert.equal(matchesSearch("42", "Title", 42), true);
  assert.equal(matchesSearch("zzz", "Title", undefined), false);
});

test("the labels say how many and why none", () => {
  assert.equal(showingLabel(3, 12, "proposal"), "Showing 3 of 12 proposals");
  assert.equal(showingLabel(1, 1, "team"), "Showing 1 of 1 team");
  assert.match(noMatchText("team", ["the word “x”"]), /No teams match the word “x”\. Press Clear/);
});
