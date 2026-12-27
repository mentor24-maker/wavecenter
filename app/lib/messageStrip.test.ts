import test from "node:test";
import assert from "node:assert/strict";
import { holdShift, stripFloats, displacedFor, emptyStrip, orphanedErrors, stripReducer, trackStep, workingFor, type StripAction } from "./messageStrip.ts";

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

test("a long step that fails, one that succeeds and one cut off each clear their working line", async () => {
  for (const [name, step] of [
    ["succeeds", () => Promise.resolve("done")],
    ["fails", () => Promise.reject(new Error("refused"))],
    ["is cut off", () => new Promise<string>((_, reject) => {
      const stop = new AbortController();
      stop.signal.addEventListener("abort", () => reject(new DOMException("cut off", "AbortError")));
      stop.abort();
    })],
  ] as const) {
    let s = emptyStrip;
    const seen: (string | null)[] = [];
    const dispatch = (a: StripAction) => { s = stripReducer(s, a); seen.push(workingFor(s, "rescore")); };
    const outcome = await trackStep(dispatch, "rescore", "Working…", step).then(() => "ok", () => "threw");
    assert.equal(outcome, name === "succeeds" ? "ok" : "threw", name);
    assert.deepEqual(seen, ["Working…", null], `${name}: the line shows, then is gone`);
  }
});

test("a refused result then says how it ended: an error stays, a success replaces it", () => {
  const failed = run({ type: "begin", scope: "rescore", text: "Working…" }, { type: "end", scope: "rescore" }, error("rescore", "Past points were not rescored. Nothing saved."));
  assert.equal(workingFor(failed, "rescore"), null);
  assert.equal(failed.current?.kind, "error");
  const again = stripReducer(failed, { type: "retry", scope: "rescore" });
  assert.equal(again.current, null);
});

// The screens WC-387 moved onto the strip keep no result of their own.
const MOVED = [
  "../HomeBoxWords.tsx", "../admin/RecalculatePoints.tsx", "../admin/RescorePastPoints.tsx", "../admin/ScoringPhase.tsx",
  "../admin/website/WebsitePages.tsx", "../admin/website/[id]/SitePageDetails.tsx",
  "../comm/Messaging.tsx", "../game/RuleVoteCells.tsx", "../game/manage/RuleTable.tsx", "../game/manage/TextDialog.tsx",
  "../game/manage/TokenTable.tsx", "../meetings/[id]/AnswerForm.tsx", "../members/MessageButton.tsx",
  "../profile/ContactSettingsForm.tsx", "../profile/EmailForm.tsx", "../profile/ProfileForm.tsx", "../profile/SocialLinksForm.tsx",
];

test("no moved screen keeps its own copy of a result", async () => {
  const { readFileSync } = await import("node:fs");
  for (const file of MOVED) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /useMessages\(\)/, `${file} uses the strip`);
    assert.doesNotMatch(source, /\bset(Message|Notice|Error|RowError)\(/, `${file} keeps its own result state`);
    assert.doesNotMatch(source, /useState<\{ (ok|kind|error)/, `${file} keeps its own result state`);
    assert.doesNotMatch(source, /role=\{[^}]*"alert"[^}]*\}[^>]*>\{(message|notice|error)/, `${file} draws its own result`);
  }
});

test("a chat's refused message is the one recorded exception: the words stay in the box and the error stays beside it", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../comm/ChatWindow.tsx", import.meta.url), "utf8");
  // Only the send box keeps a local failure; the other chat forms use the strip alone.
  assert.equal(source.match(/useState<string \| null>\(null\)/g)?.filter(Boolean).length, 2, "the send box's failure, and the unread-mark problem");
  assert.match(source, /function refuse\(text: string\) \{\n    setFailure\(text\);\n    messages\.error\(scope, text\);/);
  assert.match(source, /The text stays in the box/);
  const picker = source.slice(source.indexOf("function ContactPicker"), source.indexOf("export function Conversation"));
  assert.doesNotMatch(picker, /setFailure/);
});

test("a scope that only starts with another's letters is a different scope", () => {
  const s = run(error("rescore-preview", "Preview failed."), error("rescore", "Rescore failed."), error("added_a_project_tag", "Tag vote failed."), error("added_a_project", "Project vote failed."));
  assert.deepEqual(displacedFor(s, "rescore").map((m) => m.text), ["Rescore failed."]);
  assert.deepEqual(displacedFor(s, "rescore-preview").map((m) => m.text), ["Preview failed."]);
  assert.deepEqual(displacedFor(s, "added_a_project_tag").map((m) => m.text), ["Tag vote failed."]);
  // Only the owner of the shorter scope hears the shorter scope's error.
  const t = run(error("rescore-preview", "Preview failed."), success("x", "ok"));
  assert.equal(orphanedErrors(t, ["rescore"]).length, 1);
  assert.equal(orphanedErrors(t, ["rescore-preview"]).length, 0);
  // A scope nested under an owner with ":" still belongs to it.
  const u = run(error("chat:1:notice", "Not sent."), success("x", "ok"));
  assert.equal(displacedFor(u, "chat:1").length, 1);
});

// The screens below hold their retry rules in the component code; these read the
// source so a later edit cannot quietly undo them (WC-387 review, round 2).
import { readFileSync } from "node:fs";
const source = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

test("Game Manage: leaving the box (the × click) never re-sends the draft the server just refused", () => {
  const src = source("app/game/manage/RuleTable.tsx");
  assert.match(src, /function commit\(fromBlur = false\)/);
  assert.match(src, /if \(fromBlur && refusedDraft\.current === draft\) return;/);
  assert.match(src, /onBlur: \(\) => commit\(true\)/);
  // The tracked save starts before the transition, so "Saving…" can show.
  assert.match(src, /const saving = save\(field, draft\);\s*const sent = draft;\s*startTransition\(/);
});

test("Admin: a retry clears the error it answers, even when it is filed under another scope", () => {
  const rescore = source("app/admin/RescorePastPoints.tsx");
  const load = rescore.slice(rescore.indexOf("function load()"), rescore.indexOf("function rescore()"));
  assert.match(load, /messages\.retry\("rescore"\)/);
  const recalc = source("app/admin/RecalculatePoints.tsx");
  const recalculate = recalc.slice(recalc.indexOf("function recalculate()"), recalc.indexOf("function putLive()"));
  assert.match(recalculate, /messages\.retry\("put-live"\)/);
});

test("Message pop-up: a stored-but-not-emailed notice survives Close, and opening again resets the form", () => {
  const src = source("app/members/MessageButton.tsx");
  assert.match(src, /if \(!keepNotice\.current\) messages\.retry\(scope\);/);
  const open = src.slice(src.indexOf("function open()"), src.indexOf("function close()"));
  assert.match(open, /setDone\(false\)/);
  assert.match(src, /if \(result\.emailed\) \{[\s\S]*dialog\.current\?\.close\(\)/);
});

test("Game Manage: starting another cell never overwrites a refused edit's words (round 3)", () => {
  const src = source("app/game/manage/RuleTable.tsx");
  const start = src.slice(src.indexOf("function start("), src.indexOf("function commit("));
  assert.match(start, /if \(editing && refusedDraft\.current !== null && refusedDraft\.current === draft\) \{[\s\S]*?return;\s*\}/);
  // The early return comes before the draft is replaced.
  assert.ok(start.indexOf("refusedDraft.current === draft") < start.indexOf("setDraft("));
});

test("Message pop-up: a send attempt clears the old notice flag before any check (round 3)", () => {
  const src = source("app/members/MessageButton.tsx");
  const send = src.slice(src.indexOf("function send("), src.indexOf("return (", src.indexOf("function send(")));
  assert.ok(send.indexOf("keepNotice.current = false") !== -1);
  assert.ok(send.indexOf("keepNotice.current = false") < send.indexOf("messageProblem("));
});

test("Message strip: a row inside an open pop-up is not held by scrolling the page (round 3)", () => {
  const src = source("app/MessageStrip.tsx");
  assert.match(src, /el\.closest\("dialog\[open\]"\)\) return;/);
  assert.ok(src.indexOf('el.closest("dialog[open]")') < src.indexOf("window.scrollBy(0, shift)"));
});

test("An error goes when its form is closed, replaced or answered (round 4)", () => {
  // A chat's errors go when the chat closes or another replaces it.
  const chat = source("app/comm/ChatWindow.tsx");
  assert.match(chat, /useEffect\(\(\) => \(\) => \{ messages\.retry\(scope\); messages\.retry\(`\$\{scope\}:notice`\); \}/);
  // A Reply replaces the compose form: the old form's error goes with it.
  assert.match(source("app/comm/Messaging.tsx"), /useEffect\(\(\) => \(\) => messages\.retry\(scope\)/);
  // A new Rescore answers the old preview's error; so does putting live for the recalculation.
  const rescore = source("app/admin/RescorePastPoints.tsx");
  const fn = rescore.slice(rescore.indexOf("function rescore()"));
  assert.match(fn.slice(0, fn.indexOf("messages.track")), /messages\.retry\("rescore-preview"\)/);
  const recalc = source("app/admin/RecalculatePoints.tsx");
  const live = recalc.slice(recalc.indexOf("function putLive()"));
  assert.match(live.slice(0, live.indexOf("messages.track")), /messages\.retry\("recalculate"\)/);
});

test("Game Manage: a click blocked by a refused edit shows the refusal again (round 4)", () => {
  const src = source("app/game/manage/RuleTable.tsx");
  const start = src.slice(src.indexOf("function start("), src.indexOf("function commit("));
  assert.match(start, /messages\.error\(scope, refusedText\.current\)/);
  assert.ok(start.indexOf("messages.error(scope, refusedText.current)") < start.indexOf("setDraft("));
  assert.match(src, /refusedText\.current = refused;/);
});
