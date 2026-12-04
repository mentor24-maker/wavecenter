import test from "node:test";
import assert from "node:assert/strict";
import {
  NO_PROJECT_FILTER, filterProjects, isFilteringProjects, nextProjectSort, parentChoices, sortProjects, type ViewProject,
} from "./projectView.ts";

const project = (id: string, name: string, parent: [string, string] | null, by: string, createdAt: string, more: Partial<ViewProject> = {}): ViewProject => ({
  id, name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), description: "", parentId: parent?.[0] ?? null, parentName: parent?.[1] ?? "",
  by, createdAt, mayChange: true, ...more,
});

// In the order the page reads them: A to Z.
const PROJECTS = [
  project("b", "Budget", null, "you", "2026-11-10T10:00:00Z", { description: "Where the money goes" }),
  project("q", "Quorum", ["v", "Voting rules"], "Sasha", "2026-11-12T10:00:00Z"),
  project("s", "Quorum size", ["q", "Quorum"], "you", "2026-11-14T10:00:00Z"),
  project("star", "Q* and 100%", ["v", "Voting rules"], "a former member", "2026-11-13T10:00:00Z"),
  project("v", "Voting rules", null, "Sasha", "2026-11-11T10:00:00Z"),
];
const ids = (list: ViewProject[]) => list.map((t) => t.id);

test("a heading sorts on its first click and reverses on its second", () => {
  const byName = nextProjectSort(null, "name");
  assert.deepEqual(byName, { key: "name", ascending: true });
  assert.deepEqual(ids(sortProjects(PROJECTS, byName)), ["b", "star", "q", "s", "v"]);
  const reversed = nextProjectSort(byName, "name");
  assert.deepEqual(ids(sortProjects(PROJECTS, reversed)), ["v", "s", "q", "star", "b"]);
  // The date sorts newest first on its first click.
  assert.deepEqual(ids(sortProjects(PROJECTS, nextProjectSort(reversed, "added"))), ["s", "star", "q", "v", "b"]);
  // Parent: projects with none first, then by the parent's name; ties keep their order.
  assert.deepEqual(ids(sortProjects(PROJECTS, nextProjectSort(null, "parent"))), ["b", "v", "s", "q", "star"]);
  assert.deepEqual(ids(sortProjects(PROJECTS, nextProjectSort(null, "by"))), ["star", "q", "v", "b", "s"]);
  assert.equal(sortProjects(PROJECTS, null), PROJECTS);
});

test("the text filter matches the name, slug or description, ignoring capitals", () => {
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, text: " QUOR " })), ["q", "s"]);
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, text: "voting-rules" })), ["v"]);
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, text: "money" })), ["b"]);
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, text: "zzz" })), []);
});

test('"*", "%" and "_" are matched as typed, never as wildcards', () => {
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, text: "Q*" })), ["star"]);
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, text: "%" })), ["star"]);
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, text: "_" })), []);
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, text: "*" })), ["star"]);
});

test("the parent filter narrows to one parent's sub-projects, or to projects with no parent, and works with the text", () => {
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, parent: "v" })), ["q", "star"]);
  assert.deepEqual(ids(filterProjects(PROJECTS, { ...NO_PROJECT_FILTER, parent: "none" })), ["b", "v"]);
  assert.deepEqual(ids(filterProjects(PROJECTS, { text: "quorum", parent: "v" })), ["q"]);
  assert.equal(isFilteringProjects(NO_PROJECT_FILTER), false);
  assert.equal(isFilteringProjects({ text: "  ", parent: "any" }), false);
  assert.equal(isFilteringProjects({ text: "", parent: "none" }), true);
});

test("the Parent project dropdown lists every project that has a sub-project, A to Z", () => {
  assert.deepEqual(parentChoices(PROJECTS), [{ id: "q", name: "Quorum" }, { id: "v", name: "Voting rules" }]);
  assert.deepEqual(parentChoices([PROJECTS[0]]), []);
});
