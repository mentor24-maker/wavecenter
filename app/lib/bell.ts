/**
 * The bell for a chat message (WC-344): one plain short ding, made in the
 * browser so no sound file is kept in the repository. Client-side only for
 * `playBell`; `bellWav` is plain arithmetic.
 */

const RATE = 22_050;
const SECONDS = 0.6;

/** The ding as a WAV file: a struck-bell tone that fades out. 16-bit, one channel. */
export function bellWav(): ArrayBuffer {
  const count = Math.round(RATE * SECONDS);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const text = (at: number, word: string) => [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + count * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // uncompressed
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i += 1) {
    const t = i / RATE;
    // A short rise, then a fade that ends at silence, so there is no click.
    const loudness = Math.min(1, t / 0.005) * Math.exp(-6 * t) * (1 - i / count);
    const tone = 0.7 * Math.sin(2 * Math.PI * 880 * t) + 0.3 * Math.sin(2 * Math.PI * 1760 * t);
    view.setInt16(44 + i * 2, Math.round(tone * loudness * 0.6 * 32767), true);
  }
  return view.buffer;
}

/** One player for the whole visit: some browsers allow sound per player, once a click has used it. */
let player: HTMLAudioElement | null = null;
let unlocked = false;
/** Counts real rings, so a silent unlock that finishes late never stops one. */
let rings = 0;

function thePlayer(): HTMLAudioElement {
  player ??= new Audio(URL.createObjectURL(new Blob([bellWav()], { type: "audio/wav" })));
  return player;
}

/**
 * Call from inside a click or key press. Safari (and every iPhone browser)
 * allows sound one player at a time, and only once that player was played
 * during a gesture, so play the bell's own player silently here. Without this
 * only "Play the bell" would unlock it.
 *
 * Browsers allow a silent play with no gesture at all, so it proves nothing
 * alone: a scroll or an Escape key is ignored (`userActivation`), and only an
 * audible ring stops later gestures trying again. Answers whether this
 * gesture let the player play.
 */
export async function unlockBell(): Promise<boolean> {
  if (unlocked) return true;
  if (globalThis.navigator?.userActivation?.isActive === false) return false;
  try {
    const bell = thePlayer();
    if (!bell.paused) return !bell.muted;
    const before = rings;
    bell.muted = true;
    await bell.play();
    // A real ring started meanwhile: leave it playing, and let it answer.
    if (before !== rings) return false;
    bell.pause();
    bell.currentTime = 0;
    bell.muted = false;
    return true;
  } catch {
    // Nothing to say: a ring that is blocked says so itself.
    return false;
  }
}

/** What came of trying to ring: it rang, the browser blocked it, or it could not be played at all. */
export type Rang = "rang" | "blocked" | "failed";

export async function playBell(): Promise<Rang> {
  try {
    const bell = thePlayer();
    rings += 1;
    bell.muted = false;
    bell.currentTime = 0;
    await bell.play();
    unlocked = true;
    return "rang";
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    // Cut short by another ring or a pause, not refused.
    if (name === "AbortError") return "rang";
    if (name === "NotAllowedError") unlocked = false;
    return name === "NotAllowedError" ? "blocked" : "failed";
  }
}
