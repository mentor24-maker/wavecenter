import { test } from "node:test";
import assert from "node:assert/strict";

type Handler = (e?: unknown) => void;
const handlers: Record<string, Handler[]> = {};
(globalThis as unknown as { window: unknown }).window = {
  addEventListener: (type: string, fn: Handler) => { (handlers[type] ??= []).push(fn); },
};
const fire = (type: string, e: unknown = { button: 0 }) => (handlers[type] ?? []).forEach((fn) => fn(e));

const { afterPointerUp, watchPointer, RELEASE_GRACE_MS } = await import("./pointerHold.ts");

test("a result is not held when no pointer is down (a save by keyboard reports at once)", async () => {
  watchPointer();
  await afterPointerUp();
});

test("a result made while the pointer is down waits until just after its release", async () => {
  watchPointer();
  fire("pointerdown");
  let released = false;
  const held = afterPointerUp().then(() => { released = true; });
  await new Promise((r) => setTimeout(r, RELEASE_GRACE_MS + 20));
  assert.equal(released, false, "still held while the pointer is down");
  fire("pointerup");
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(released, false, "the click after the release is handled first");
  await held;
  assert.equal(released, true);
});

test("a right-button press is not counted, so a missing release cannot hold a result", async () => {
  watchPointer();
  fire("pointerdown", { button: 2 });
  await afterPointerUp();
});

test("a context menu or a window losing focus clears a press whose release never comes", async () => {
  watchPointer();
  fire("pointerdown");
  fire("contextmenu");
  await afterPointerUp();
  fire("pointerdown");
  fire("blur");
  await afterPointerUp();
});
