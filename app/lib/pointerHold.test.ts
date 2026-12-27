import { test } from "node:test";
import assert from "node:assert/strict";

type Handler = () => void;
const handlers: Record<string, Handler[]> = {};
(globalThis as unknown as { window: unknown }).window = {
  addEventListener: (type: string, fn: Handler) => { (handlers[type] ??= []).push(fn); },
};
const fire = (type: string) => (handlers[type] ?? []).forEach((fn) => fn());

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
