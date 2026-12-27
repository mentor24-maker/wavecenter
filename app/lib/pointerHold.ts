/**
 * Holds a result back while a mouse button or finger is down, so a message
 * that changes the layout never moves a row between the press and the
 * release of a click. A save made on blur happens as the pointer goes down;
 * its result waits until just after the release (and the click it makes).
 * A save made by keyboard has no pointer down, so it reports at once.
 */

/** Long enough for the click that follows a release to be handled first. */
export const RELEASE_GRACE_MS = 60;
/** A pointer that never reports its release (lost, cancelled) must not hold a result forever. */
export const MAX_HOLD_MS = 3000;

let down = 0;
let listening = false;
const waiting = new Set<() => void>();

/** Only the main button makes a click; any other press (a right-click's menu may eat its release) is not counted. */
function onDown(e: PointerEvent) { if (e.button === 0) down += 1; }
function onUp() {
  down = 0;
  if (waiting.size === 0) return;
  const release = [...waiting];
  waiting.clear();
  setTimeout(() => release.forEach((fn) => fn()), RELEASE_GRACE_MS);
}

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onUp, true);
  // A context menu or a window losing focus can swallow the release: stop counting the press.
  window.addEventListener("contextmenu", onUp, true);
  window.addEventListener("blur", onUp);
}

/** Start watching the pointer (call once the page is on screen, before any save can happen). */
export function watchPointer(): void { listen(); }

/** Resolves at once when no pointer is down, otherwise just after its release (or after MAX_HOLD_MS). */
export function afterPointerUp(): Promise<void> {
  if (down === 0) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { waiting.delete(done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { down = 0; done(); }, MAX_HOLD_MS);
    waiting.add(done);
  });
}
