// Alphire UX 1.3: the Title Case rule, word by word (WC-382). Used by the test
// that sweeps every screen's source for headings, labels, buttons and tabs.
const SMALL = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'so', 'yet', 'as', 'at', 'by', 'in', 'of', 'on', 'to', 'up', 'via', 'per', 'vs', 'with', 'from', 'into', 'onto']);

/** `text` written in Title Case: first word, and first word after a colon or an opening bracket, capitalised; so is every word but the small ones. Words already carrying a capital or a digit are left alone. */
export function toTitleCase(text, { start = true, end = true } = {}) {
  // `start` / `end` say whether the text opens / closes the whole label; a piece next to something filled in does not (Alphire UX 1.4).
  let afterBreak = start;
  const lastIdx = end ? [...text.matchAll(/\S+/g)].pop()?.index : -1;
  return text.replace(/(\S+)/g, (raw, _w, offset) => {
    const m = /^([("'“‘[]*)(.*?)([)"'”’\].,;:!?…]*)$/.exec(raw);
    const [, open, core, close] = m;
    let out = core;
    const first = afterBreak || /[([]/.test(open);
    if (/^[a-z]/.test(core) && !/^['’]/.test(open) && (first || offset === lastIdx || !SMALL.has(core.toLowerCase()))) out = core[0].toUpperCase() + core.slice(1);
    afterBreak = /:$/.test(close);
    return open + out + close;
  });
}

/** Whether `text` already is in Title Case. */
export function isTitleCase(text, where) {
  return toTitleCase(text, where) === text;
}
