import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bellWav, playBell, unlockBell } from './bell.ts';

test('the bell is a short WAV that starts and ends silent', () => {
  const buffer = bellWav();
  const view = new DataView(buffer);
  const word = (at: number) => String.fromCharCode(...new Uint8Array(buffer, at, 4));
  assert.equal(word(0), 'RIFF');
  assert.equal(word(8), 'WAVE');
  assert.equal(view.getUint32(40, true), buffer.byteLength - 44);
  const seconds = view.getUint32(40, true) / view.getUint32(28, true);
  assert.ok(seconds > 0.2 && seconds < 1);
  assert.equal(view.getInt16(44, true), 0);
  assert.ok(Math.abs(view.getInt16(buffer.byteLength - 2, true)) < 50);
});

// One test, in order: the player and what it has learned live for the whole visit.
test('a gesture unlocks the one player silently, without cutting off a ring', async () => {
  const calls: string[] = [];
  let refuse: string | null = 'NotAllowedError';
  let made = 0;
  class FakeAudio {
    paused = true;
    muted = false;
    currentTime = 0;
    constructor() { made += 1; }
    async play() {
      if (refuse) throw Object.assign(new Error(refuse), { name: refuse });
      calls.push(this.muted ? 'play muted' : 'play');
    }
    pause() { calls.push('pause'); }
  }
  Object.assign(globalThis, { Audio: FakeAudio });

  await unlockBell(); // refused: the next gesture tries again
  assert.equal(await playBell(), 'blocked');
  refuse = 'AbortError';
  assert.equal(await playBell(), 'rang');
  refuse = 'NotSupportedError';
  assert.equal(await playBell(), 'failed');

  refuse = null;
  // The gesture on "Play the bell": the unlock starts first, the ring follows at once.
  await Promise.all([unlockBell(), playBell()]);
  assert.deepEqual(calls, ['play muted', 'play']);

  await unlockBell(); // already unlocked: nothing more is played
  assert.equal(calls.length, 2);
  assert.equal(made, 1);
});

test('only a real gesture counts, and a silent play never stops later ones trying', async () => {
  // The player from the test above is kept; a blocked ring forgets that it was unlocked.
  let played = 0;
  let refuse = true;
  const proto = Object.getPrototypeOf(new Audio('')) as { play: () => Promise<void> };
  proto.play = async () => {
    if (refuse) throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
    played += 1;
  };
  assert.equal(await playBell(), 'blocked');
  refuse = false;

  const activation = { isActive: false };
  Object.defineProperty(globalThis.navigator, 'userActivation', { value: activation, configurable: true });
  assert.equal(await unlockBell(), false); // a scroll, or Escape
  assert.equal(played, 0);
  activation.isActive = true;
  assert.equal(await unlockBell(), true);
  assert.equal(await unlockBell(), true);
  assert.equal(played, 2); // tried again: no ring has been heard yet
});
