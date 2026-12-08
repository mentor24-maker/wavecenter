import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faviconText, keepFavicon, leaveFavicon, showUnreadOnFavicon } from './faviconBadge.ts';

test('the circle says the number up to 9, then 9+, and nothing at 0', () => {
  assert.equal(faviconText(0), null);
  assert.equal(faviconText(1), '1');
  assert.equal(faviconText(9), '9');
  assert.equal(faviconText(10), '9+');
  assert.equal(faviconText(Number.NaN), null);
  assert.equal(faviconText(-3), null);
});

// One test, in order: what has been drawn lives for the whole visit.
test('the icon link follows the count and gets its own address back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let href = '/icon.png';
  const link = {
    dataset: {} as { plainHref?: string },
    getAttribute: () => href,
    setAttribute: (_: string, value: string) => { href = value; },
  };
  const written: string[] = [];
  let last = '';
  const pen = {
    drawImage() {}, beginPath() {}, arc() {}, fill() {},
    fillText(text: string) { last = text; written.push(text); },
  };
  const loading: (() => void)[] = [];
  const finish = () => loading.splice(0).forEach((load) => load());
  Object.assign(globalThis, {
    document: {
      head: { querySelectorAll: () => [link] },
      createElement: () => ({ getContext: () => pen, toDataURL: () => `data:${last}` }),
    },
    Image: class {
      onload = () => {};
      set src(_: string) { loading.push(() => this.onload()); }
    },
    MutationObserver: class { observe() {} disconnect() {} },
  });

  showUnreadOnFavicon(3);
  finish();
  assert.equal(href, 'data:3');

  showUnreadOnFavicon(12);
  finish();
  assert.equal(href, 'data:9+');

  showUnreadOnFavicon(0);
  assert.equal(href, '/icon.png');

  // Read before the picture was ready: the late picture is dropped.
  showUnreadOnFavicon(2);
  showUnreadOnFavicon(0);
  finish();
  assert.equal(href, '/icon.png');

  // Moving between pages keeps the number; signing out takes it off.
  showUnreadOnFavicon(4);
  finish();
  // The next header arrives, and its count is slow: no blink while it is asked.
  leaveFavicon();
  keepFavicon();
  t.mock.timers.tick(5000);
  assert.equal(href, 'data:4');
  leaveFavicon();
  t.mock.timers.tick(5000);
  assert.equal(href, '/icon.png');
});
