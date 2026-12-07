import test from "node:test";
import assert from "node:assert/strict";
import { discussionBoardHref, discussionPodLine, PROJECT_PODS, TEAM_PODS, teamDiscussionBoardHref } from "./projectPods.ts";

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

test("the project pods say exactly what they always said", () => {
  assert.equal(PROJECT_PODS[0].purpose, "Every Projects thread about this project.");
  assert.equal(PROJECT_PODS[2].emptyBecause, "No tasks are linked to projects yet: a task has no project field.");
  assert.equal(PROJECT_PODS[4].emptyBecause, "Nothing to count yet: no tasks, threads or proposals are linked to projects.");
});
