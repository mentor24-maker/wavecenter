// The model a lane may be set to (WC-379): scripts/lib/modelSetting.mjs checks the
// tracker's answer against the list in scripts/lib/laneModels.mjs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { modelFrom } from "./modelSetting.mjs";

test("Opus 5.6 is accepted by name", () => {
  assert.deepEqual(modelFrom("model.loop-build=claude-opus-5-6", "loop-build"), { model: "claude-opus-5-6" });
});

test("the four older models and default are still accepted", () => {
  for (const id of ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2", "default"]) {
    assert.deepEqual(modelFrom(`model.loop-review=${id}`, "loop-review"), { model: id });
  }
});

test("an id not on the list is still refused, with the reason", () => {
  const r = modelFrom("model.loop-build=claude-opus-9-9", "loop-build");
  assert.equal(r.model, undefined);
  assert.match(r.problem, /not "default" or a model on the Settings page's list/);
});
