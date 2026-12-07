import test from "node:test";
import assert from "node:assert/strict";
import { discussionBoardHref, discussionPodLine, PROJECT_PODS, reportingPodLine } from "./projectPods.ts";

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
    "No discussion yet: once a thread is started, its numbers show here. Tasks and proposals are not linked to projects yet.",
  );
  assert.equal(reportingPodLine({ threads: 2, replies: 5, posters: 3 }), "2 threads, 5 replies, 3 members posting.");
});
