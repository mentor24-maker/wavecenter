import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bellWav } from './bell.ts';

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
