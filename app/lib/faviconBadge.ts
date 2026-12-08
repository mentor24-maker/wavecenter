/**
 * The red number on the browser tab's icon for unread Comm messages (WC-345:
 * "Add a red number on the favicon to show unread messages in Comm").
 *
 * The WaveCenter icon (app/icon.png, as the page's own icon link serves it)
 * is drawn on a canvas with a red circle and the number, and the page's icon
 * links are pointed at that picture. Each link keeps its own address aside,
 * so the plain icon comes back exactly. Browser only, apart from
 * `faviconText`. A browser that cannot draw it keeps the plain icon: the
 * header's Comm badge still says what is waiting.
 */
import { unreadBadge } from '../../core/chat.ts';

const SIZE = 96;
/** Long enough for the next page's header to take over, so the number does not blink between pages. */
const LEAVE_MS = 1000;

/** What the circle says for `count` unread messages (the header badge's rule), or null for no circle. */
export function faviconText(count: number): string | null {
  return unreadBadge(count);
}

/** The text asked for last. A picture that finishes drawing late checks it is still wanted. */
let wanted: string | null = null;
let drawn: { text: string; url: string } | null = null;
let watcher: MutationObserver | null = null;
let leaving: ReturnType<typeof setTimeout> | undefined;

const iconLinks = () => Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));

function point(url: string) {
  for (const link of iconLinks()) {
    if (link.getAttribute('href') === url) continue;
    const now = link.getAttribute('href') ?? '';
    // One of our own pictures is never kept as the plain address.
    if (!now.startsWith('data:')) link.dataset.plainHref = now;
    link.setAttribute('href', url);
  }
}

function restore() {
  watcher?.disconnect();
  watcher = null;
  for (const link of iconLinks()) {
    if (link.dataset.plainHref === undefined) continue;
    link.setAttribute('href', link.dataset.plainHref);
    delete link.dataset.plainHref;
  }
}

function draw(plainHref: string, text: string, done: (url: string) => void) {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const pen = canvas.getContext('2d');
    if (!pen) return;
    pen.drawImage(image, 0, 0, SIZE, SIZE);
    // Large, so it can still be read at the 16 pixels a tab gives it.
    const radius = SIZE * 0.34;
    const centre = SIZE - radius;
    pen.fillStyle = '#d7141c';
    pen.beginPath();
    pen.arc(centre, centre, radius, 0, Math.PI * 2);
    pen.fill();
    pen.fillStyle = '#fff';
    pen.font = `bold ${text.length > 1 ? SIZE * 0.4 : SIZE * 0.54}px sans-serif`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(text, centre, centre + SIZE * 0.03);
    done(canvas.toDataURL('image/png'));
  };
  image.src = plainHref;
}

/** Show `count` unread messages on the tab's icon. 0, or a count that is not one, puts the plain icon back. */
export function showUnreadOnFavicon(count: number): void {
  keepFavicon();
  wanted = faviconText(count);
  const text = wanted;
  if (!text) return restore();
  const put = (url: string) => {
    if (wanted !== text) return;
    point(url);
    // A page change can put a fresh, plain icon link in the head.
    if (!watcher) {
      watcher = new MutationObserver(() => {
        if (drawn && drawn.text === wanted) point(drawn.url);
      });
      watcher.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
    }
  };
  if (drawn?.text === text) return put(drawn.url);
  const link = iconLinks()[0];
  const plain = link && (link.dataset.plainHref ?? link.getAttribute('href'));
  if (!plain) return;
  draw(plain, text, (url) => {
    if (wanted !== text) return;
    drawn = { text, url };
    put(url);
  });
}

/**
 * A page's header has arrived: call off the last one's leaving at once. Its own
 * count may take longer than LEAVE_MS, and the number stays until it answers.
 */
export function keepFavicon(): void {
  clearTimeout(leaving);
}

/**
 * The header is going away. Put the plain icon back unless another page's
 * header arrives first; after signing out none does.
 */
export function leaveFavicon(): void {
  clearTimeout(leaving);
  leaving = setTimeout(() => {
    wanted = null;
    restore();
  }, LEAVE_MS);
}
