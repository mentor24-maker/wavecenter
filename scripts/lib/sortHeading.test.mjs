// WC-388: every sortable table uses the one shared heading, and none keeps its own copy.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const TABLES = [
  "app/members/MemberTable.tsx", "app/comm/Messaging.tsx", "app/game/FinishedTasksTable.tsx",
  "app/projects/ProjectsTable.tsx", "app/projects/TagsTable.tsx", "app/tasks/TaskList.tsx",
  "app/proposals/ProposalList.tsx", "app/teams/TeamManager.tsx", "app/admin/website/WebsitePages.tsx",
  "app/game/manage/RuleTable.tsx", "app/game/manage/TokenTable.tsx",
];

for (const file of TABLES) {
  test(`${file} sorts with the shared SortHeading`, () => {
    const src = readFileSync(file, "utf8");
    assert.match(src, /import SortHeading/);
    assert.doesNotMatch(src, /className="sort"/, "no private copy of the sort button");
  });
}

test("the shared heading is a real button with aria-sort", () => {
  const src = readFileSync("app/SortHeading.tsx", "utf8");
  assert.match(src, /<button type="button" className="sort"/);
  assert.match(src, /aria-sort=\{state\}/);
});

test("the tables with search use the shared search box with a Clear button", () => {
  for (const file of ["app/proposals/ProposalList.tsx", "app/teams/TeamManager.tsx", "app/admin/website/WebsitePages.tsx", "app/game/manage/RuleTable.tsx"]) {
    assert.match(readFileSync(file, "utf8"), /<TableSearch/);
  }
  assert.match(readFileSync("app/TableSearch.tsx", "utf8"), />Clear</);
});
