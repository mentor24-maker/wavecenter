import test from "node:test";
import assert from "node:assert/strict";
import { answersText, saveFailureText, savedText } from "./meetingView.ts";

test("a meeting that saved without its invitations is never called not saved", () => {
  const text = saveFailureText({ ok: false, meetingId: "m1", invitesFailed: true, error: "the database did not take them." });
  assert.equal(text, "The meeting saved, but the invitations did not: the database did not take them. Save again to retry the invitations.");
  assert.doesNotMatch(text, /Not saved|Nothing was saved/);
});

test("a save the database refused says Not saved, with the reason", () => {
  assert.equal(
    saveFailureText({ ok: false, error: "Only members of Walkers can plan its meetings." }),
    "Not saved. Only members of Walkers can plan its meetings.",
  );
});

test("an invitations flag without a saved meeting id is treated as not saved", () => {
  assert.match(saveFailureText({ ok: false, invitesFailed: true, error: "x" }), /^Not saved\. /);
});

const names: Record<string, string> = { zoe: "Zoe", ann: "Ann", tom: "Tom" };
const nameOf = (id: string) => names[id] ?? "A member";

test("a save that sent every invitation says so", () => {
  assert.equal(savedText("Kickoff", 0, [], nameOf), "Kickoff: saved.");
  assert.equal(savedText("Kickoff", 2, [], nameOf), "Kickoff: saved. The invitation went to all 2 new invitees by email and in their WaveCenter inbox.");
  assert.equal(savedText("Kickoff", 1, [], nameOf), "Kickoff: saved. The invitation went to the new invitee by email and in their WaveCenter inbox.");
});

test("a save names who was not emailed, and why, and still calls the meeting saved", () => {
  const text = savedText("Kickoff", 2, [
    { memberId: "zoe", inInbox: true, reason: "WaveCenter has no email service set up yet" },
    { memberId: "ann", inInbox: false, reason: "WaveCenter could not put the invitation in their inbox." },
  ], nameOf);
  assert.equal(text,
    "Kickoff: saved. The invitation is in 2 new invitees’ WaveCenter inbox. Zoe was not emailed: WaveCenter has no email service set up yet. " +
    "Ann was not sent the invitation at all: WaveCenter could not put the invitation in their inbox.");
  assert.doesNotMatch(text, /Not saved/);
});

test("each invitee shows with their answer, Pending until they give one", () => {
  assert.equal(answersText(["zoe", "ann", "tom"], { zoe: "accepted", ann: "declined" }, nameOf), "Zoe: Accepted, Ann: Declined, Tom: Pending");
});
