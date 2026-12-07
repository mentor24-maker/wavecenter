import test from "node:test";
import assert from "node:assert/strict";
import { developmentTasks, discussionBoardHref, discussionPodLine, PROJECT_PODS, reportingPodLine, TEAM_PODS, teamDiscussionBoardHref } from "./projectPods.ts";

test("a project page has Dane's six pods, in his order", () => {
  assert.deepEqual(
    PROJECT_PODS.map((p) => p.title),
    ["Discussion", "Featured content", "Development", "Participation", "Reporting", "Proposals"],
  );
});

test("every pod says what it is for and why it is empty, in a sentence", () => {
  for (const pod of PROJECT_PODS) {
    assert.match(pod.purpose, /^[A-Z].*\.$/, `${pod.title}: purpose`);
    assert.match(pod.emptyBecause, /^[A-Z].*\.$/, `${pod.title}: empty reason`);
  }
});

test("pod keys are unique, so each pod's id on the page is too", () => {
  assert.equal(new Set(PROJECT_PODS.map((p) => p.key)).size, PROJECT_PODS.length);
});

test("the Discussion pod leads to the project's board and counts its threads", () => {
  assert.equal(discussionBoardHref("abc"), "/projects/items/abc/discussion");
  assert.equal(discussionPodLine(0), "No threads yet: start the first one.");
  assert.equal(discussionPodLine(1), "1 thread so far.");
  assert.equal(discussionPodLine(4), "4 threads so far.");
});

test("the Reporting pod gives the discussion's numbers, or says why it has none", () => {
  assert.equal(
    reportingPodLine({ threads: 0, replies: 0, posters: 0 }),
    "No discussion yet: once a thread is started, its numbers show here. Tasks and proposals are not counted here yet.",
  );
  assert.equal(reportingPodLine({ threads: 2, replies: 5, posters: 3 }), "2 threads, 5 replies, 3 members posting.");
});

test("a team page has the same six pods in the same order, worded for teams (WC-327)", () => {
  assert.deepEqual(TEAM_PODS.map((p) => [p.key, p.title]), PROJECT_PODS.map((p) => [p.key, p.title]));
  for (const pod of TEAM_PODS) {
    assert.match(pod.purpose, /^[A-Z].*\.$/, `${pod.title}: purpose`);
    assert.match(pod.emptyBecause, /^[A-Z].*\.$/, `${pod.title}: empty reason`);
    assert.doesNotMatch(`${pod.purpose} ${pod.emptyBecause}`, /project/i, `${pod.title} still says project`);
  }
  assert.equal(TEAM_PODS[0].emptyBecause, "No threads yet: start the first one.");
  assert.equal(teamDiscussionBoardHref("abc"), "/teams/abc/discussion");
});

test("the Development pod lists the most important tasks first, newest first within a priority, ten at most", () => {
  const task = (id: string, priority: "urgent" | "high" | "normal" | "low", day: number) => ({
    id,
    priority,
    createdAt: `2026-12-${String(day).padStart(2, "0")}T12:00:00Z`,
  });
  const some = [task("low", "low", 9), task("old-high", "high", 1), task("urgent", "urgent", 1), task("new-high", "high", 5), task("normal", "normal", 8)];
  assert.deepEqual(developmentTasks(some).map((t) => t.id), ["urgent", "new-high", "old-high", "normal", "low"]);
  const many = Array.from({ length: 12 }, (_, i) => task(`t${i}`, "normal", i + 1));
  assert.equal(developmentTasks(many).length, 10);
  assert.equal(developmentTasks(many)[0].id, "t11");
});

test("the Development pod no longer says a task has no project field", () => {
  const pod = PROJECT_PODS.find((p) => p.key === "development");
  assert.equal(pod?.emptyBecause, "No tasks are linked to this project yet.");
});
